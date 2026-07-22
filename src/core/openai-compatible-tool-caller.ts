/**
 * OpenAI 兼容版 ToolModelCaller:让教练引擎能用 DeepSeek(及任意 OpenAI 兼容 + 支持 function calling
 * 的服务)真跑工具调用循环。与 Claude 的 tool_use 不同,这里走 OpenAI 的 tools/tool_calls 格式。
 * 复用 openai-compatible-analyzer 的 endpoint/header/boundFetch。纯 TS、零 RN 依赖;失败抛错。
 * 设计见 docs/coach-agent-b1-spec.md。
 */
import type { ChatContext } from './analyzer';
import { SYSTEM_COACH, boundFetch, chatContextText, nowSystemText } from './analyzer-shared';
import type { CoachTurn, ModelStep, ToolCall, ToolModelCaller } from './coach-agent';
import type { CoachToolName, CoachToolSpec } from './coach-tools';
import { chatCompletionsEndpoint } from './openai-compatible-analyzer';

export type OpenAICompatibleToolCallerConfig = {
  apiKey: string;
  baseUrl: string;
  model: string;
  kind?: string; // 仅用于错误信息(默认 deepseek)
  timeoutMs?: number;
  fetchImpl?: typeof fetch; // 注入用于测试
};

type OAIToolCall = { id: string; type: 'function'; function: { name: string; arguments: string } };
type OAIMessage = {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: OAIToolCall[];
  tool_call_id?: string;
};

export class OpenAICompatibleToolCaller implements ToolModelCaller {
  private readonly url: string;
  private readonly kind: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly config: OpenAICompatibleToolCallerConfig) {
    this.url = chatCompletionsEndpoint(config.baseUrl);
    this.kind = config.kind ?? 'deepseek';
    this.timeoutMs = config.timeoutMs ?? 30_000;
    this.fetchImpl = config.fetchImpl ?? boundFetch;
  }

  async next(
    turns: CoachTurn[],
    tools: CoachToolSpec[],
    context?: ChatContext,
  ): Promise<ModelStep> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const system = [SYSTEM_COACH, nowSystemText(context?.now), chatContextText(context)]
        .filter(Boolean)
        .join('\n\n');
      const messages: OAIMessage[] = [
        { role: 'system', content: system },
        ...turns.flatMap(toOpenAIMessages),
      ];

      const res = await this.fetchImpl(this.url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${this.config.apiKey}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: this.config.model,
          max_tokens: 1024,
          temperature: 0.6,
          tools: tools.map((t) => ({
            type: 'function',
            function: { name: t.name, description: t.description, parameters: t.parameters },
          })),
          tool_choice: 'auto', // 模型自己决定:回话 or 调工具
          messages,
        }),
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`${this.kind} API ${res.status}: ${body.slice(0, 200)}`);
      }
      const json = (await res.json()) as {
        choices?: { message?: { content?: string | null; tool_calls?: OAIToolCall[] } }[];
      };
      return parseStep(json.choices?.[0]?.message ?? {});
    } finally {
      clearTimeout(timer);
    }
  }
}

/** CoachTurn → OpenAI 消息(一个 tool_result turn 展开成多条 role:'tool' 消息)。 */
function toOpenAIMessages(turn: CoachTurn): OAIMessage[] {
  switch (turn.role) {
    case 'user':
    case 'assistant':
      return [{ role: turn.role, content: turn.content }];
    case 'tool_use':
      return [
        {
          role: 'assistant',
          content: turn.text ?? null,
          tool_calls: turn.calls.map((c) => ({
            id: c.id,
            type: 'function',
            function: { name: c.name, arguments: JSON.stringify(c.args) },
          })),
        },
      ];
    case 'tool_result':
      return turn.results.map((r) => ({
        role: 'tool',
        tool_call_id: r.call.id,
        content: r.result.summary,
      }));
  }
}

/** OpenAI 响应 message → ModelStep(有 tool_calls 即调工具,否则终答)。 */
function parseStep(message: { content?: string | null; tool_calls?: OAIToolCall[] }): ModelStep {
  const text = (message.content ?? '').trim();
  const toolCalls = message.tool_calls ?? [];
  if (toolCalls.length > 0) {
    const calls: ToolCall[] = toolCalls.map((tc) => ({
      id: tc.id,
      name: tc.function.name as CoachToolName,
      args: parseArgs(tc.function.arguments),
    }));
    return { kind: 'tool_calls', text: text || undefined, calls };
  }
  return { kind: 'final', text: text || '嗯,我在听。' };
}

/** 稳健解析工具参数(OpenAI 的 arguments 是 JSON 字符串);非法则退化为空对象。 */
function parseArgs(raw: string | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    const o = JSON.parse(raw);
    return o && typeof o === 'object' ? (o as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
