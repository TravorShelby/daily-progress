/**
 * Claude 版 ToolModelCaller:让教练引擎能真调 Anthropic Messages API——tool use,模型**自主决定**
 * 回话还是调工具(不强制 tool_choice)。复用 claude-analyzer 的传输套路(header/超时/可注入 fetch)。
 *
 * 纯 TS、零 RN/Expo 依赖;失败抛错(上层决定怎么提示)。设计见 docs/coach-agent-b1-spec.md。
 */
import type { ChatContext } from './analyzer';
import { SYSTEM_COACH, boundFetch, chatContextText, nowSystemText } from './analyzer-shared';
import { DEFAULT_CLAUDE_MODEL } from './claude-analyzer';
import type { CoachTurn, ModelStep, ToolCall, ToolModelCaller } from './coach-agent';
import type { CoachToolName, CoachToolSpec } from './coach-tools';

const API_URL = 'https://api.anthropic.com/v1/messages';
const ANTHROPIC_VERSION = '2023-06-01';

export type ClaudeToolCallerConfig = {
  apiKey: string;
  model?: string;
  timeoutMs?: number;
  /** web 目标需置 true 才能浏览器直连(BYOK 本地优先)。 */
  directBrowserAccess?: boolean;
  /** 注入用于测试。 */
  fetchImpl?: typeof fetch;
};

// Anthropic 消息内容块(仅用到这三种)
type ContentBlock =
  | { type: 'text'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: unknown }
  | { type: 'tool_result'; tool_use_id: string; content: string };

type AnthropicMessage = { role: 'user' | 'assistant'; content: string | ContentBlock[] };

export class ClaudeToolCaller implements ToolModelCaller {
  private readonly model: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly config: ClaudeToolCallerConfig) {
    this.model = config.model || DEFAULT_CLAUDE_MODEL;
    this.timeoutMs = config.timeoutMs ?? 20_000;
    this.fetchImpl = config.fetchImpl ?? boundFetch;
  }

  private buildHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      'x-api-key': this.config.apiKey,
      'anthropic-version': ANTHROPIC_VERSION,
    };
    if (this.config.directBrowserAccess) {
      headers['anthropic-dangerous-direct-browser-access'] = 'true';
    }
    return headers;
  }

  async next(
    turns: CoachTurn[],
    tools: CoachToolSpec[],
    context?: ChatContext,
  ): Promise<ModelStep> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      // 静态教练人设加缓存;动态个人语境作为第二个 system block(不缓存)
      const system: { type: 'text'; text: string; cache_control?: { type: 'ephemeral' } }[] = [
        { type: 'text', text: SYSTEM_COACH, cache_control: { type: 'ephemeral' } },
      ];
      // 当前时间与个人语境作为动态 system block(不缓存)
      const nowText = nowSystemText(context?.now);
      if (nowText) system.push({ type: 'text', text: nowText });
      const contextText = chatContextText(context);
      if (contextText) system.push({ type: 'text', text: contextText });

      const res = await this.fetchImpl(API_URL, {
        method: 'POST',
        headers: this.buildHeaders(),
        signal: controller.signal,
        body: JSON.stringify({
          model: this.model,
          max_tokens: 1024,
          system,
          tools: tools.map((t) => ({
            name: t.name,
            description: t.description,
            input_schema: t.parameters,
          })),
          tool_choice: { type: 'auto' }, // 模型自己决定:回话 or 调工具
          messages: turns.map(toAnthropicMessage),
        }),
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`Claude API ${res.status}: ${body.slice(0, 200)}`);
      }
      const json = (await res.json()) as { content?: ContentBlock[] };
      return parseStep(json.content ?? []);
    } finally {
      clearTimeout(timer);
    }
  }
}

/** CoachTurn → Anthropic 消息(把工具调用/结果映射成 content 块)。 */
function toAnthropicMessage(turn: CoachTurn): AnthropicMessage {
  switch (turn.role) {
    case 'user':
    case 'assistant':
      return { role: turn.role, content: turn.content };
    case 'tool_use': {
      const blocks: ContentBlock[] = [];
      if (turn.text) blocks.push({ type: 'text', text: turn.text });
      for (const c of turn.calls) {
        blocks.push({ type: 'tool_use', id: c.id, name: c.name, input: c.args });
      }
      return { role: 'assistant', content: blocks };
    }
    case 'tool_result':
      return {
        role: 'user',
        content: turn.results.map((r) => ({
          type: 'tool_result',
          tool_use_id: r.call.id,
          content: r.result.summary,
        })),
      };
  }
}

/** Anthropic 响应 content → ModelStep(有 tool_use 块即调工具,否则终答)。 */
function parseStep(content: ContentBlock[]): ModelStep {
  const text = content
    .filter((b): b is Extract<ContentBlock, { type: 'text' }> => b.type === 'text')
    .map((b) => b.text)
    .join('')
    .trim();
  const calls: ToolCall[] = content
    .filter((b): b is Extract<ContentBlock, { type: 'tool_use' }> => b.type === 'tool_use')
    .map((b) => ({
      id: b.id,
      name: b.name as CoachToolName,
      args: (b.input && typeof b.input === 'object' ? b.input : {}) as Record<string, unknown>,
    }));
  if (calls.length > 0) return { kind: 'tool_calls', text: text || undefined, calls };
  return { kind: 'final', text: text || '嗯,我在听。' };
}
