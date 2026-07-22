/**
 * Claude API 分析器。用全局 fetch 直连 Anthropic Messages API,tool use 强制结构化输出,
 * 静态 system 段加 prompt 缓存。**失败时抛错**,由 AnalyzerService 决定回退(保证 analyzedBy 准确)。
 * 提示词/校验/组装与 OpenAI 兼容路径共享(见 analyzer-shared.ts)。设计见 docs/03-ai-design.md。
 */
import type {
  AnalyzeInput,
  AnalyzeResult,
  ChatInput,
  ConnectionInput,
  ConnectionResult,
  GuidedCompileInput,
  GuidedContext,
  ProgressAnalyzer,
  ReviewInput,
  ReviewResult,
  ThemeMergeInput,
  ThemeMergeResult,
} from './analyzer';
import {
  SYSTEM_ANALYZE,
  SYSTEM_CHAT,
  SYSTEM_EXPLAIN_CONNECTION,
  SYSTEM_GUIDED,
  SYSTEM_REVIEW,
  SYSTEM_THEME_MERGE,
  analyzeUserText,
  answersToText,
  assembleAnalyze,
  assembleConnection,
  assembleQuestions,
  assembleReview,
  assembleThemeMerge,
  boundFetch,
  chatContextText,
  connectionUserText,
  guidedUserText,
  reviewUserText,
  themeMergeUserText,
} from './analyzer-shared';
import { CATEGORY_KEYS } from './models';

const API_URL = 'https://api.anthropic.com/v1/messages';
const ANTHROPIC_VERSION = '2023-06-01';
export const DEFAULT_CLAUDE_MODEL = 'claude-haiku-4-5-20251001';

export type ClaudeConfig = {
  apiKey: string;
  model?: string;
  timeoutMs?: number;
  /** web 目标需要置 true 才能在浏览器直连(BYOK 本地优先,可接受)。 */
  directBrowserAccess?: boolean;
  /** 注入用于测试。 */
  fetchImpl?: typeof fetch;
};

const ANALYZE_TOOL = {
  name: 'record_analysis',
  description: '记录对用户当天文字的进步分析',
  input_schema: {
    type: 'object',
    properties: {
      progressPoints: {
        type: 'array',
        description: '拆出的具体进步点',
        items: {
          type: 'object',
          properties: {
            text: { type: 'string', description: '凝练后的一条进步,简洁具体' },
            category: { type: 'string', enum: CATEGORY_KEYS },
            magnitude: { type: 'integer', enum: [1, 2, 3] },
            tags: { type: 'array', items: { type: 'string' }, description: '0-2 个关键词标签' },
          },
          required: ['text', 'category', 'magnitude', 'tags'],
        },
      },
      summary: { type: 'string' },
      encouragement: { type: 'string' },
      highlight: { type: 'string' },
    },
    required: ['progressPoints', 'summary', 'encouragement'],
  },
} as const;

const QUESTIONS_TOOL = {
  name: 'record_questions',
  description: '返回引导问题',
  input_schema: {
    type: 'object',
    properties: { questions: { type: 'array', items: { type: 'string' } } },
    required: ['questions'],
  },
} as const;

const THEME_MERGE_TOOL = {
  name: 'record_merges',
  description: '把新词并入已有主题的建议(只允许并入已有主题,不新建)',
  input_schema: {
    type: 'object',
    properties: {
      merges: {
        type: 'array',
        description: '每项:把一个新词并入一个已有主题',
        items: {
          type: 'object',
          properties: {
            tag: { type: 'string', description: '新词(必须来自给定的新词列表)' },
            themeId: { type: 'string', description: '已有主题的 id(必须来自给定清单)' },
          },
          required: ['tag', 'themeId'],
        },
      },
    },
    required: ['merges'],
  },
} as const;

const EXPLAIN_CONNECTION_TOOL = {
  name: 'record_connection',
  description: '返回对两个主题为什么常一起出现的解读',
  input_schema: {
    type: 'object',
    properties: {
      text: { type: 'string', description: '2-3 句温暖、具体、基于证据的解读' },
    },
    required: ['text'],
  },
} as const;

const REVIEW_TOOL = {
  name: 'record_review',
  description: '返回成长回顾',
  input_schema: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      narrative: { type: 'string' },
      highlights: { type: 'array', items: { type: 'string' } },
      suggestion: { type: 'string' },
    },
    required: ['title', 'narrative', 'highlights', 'suggestion'],
  },
} as const;

export class ClaudeAnalyzer implements ProgressAnalyzer {
  readonly kind = 'claude' as const;
  private readonly model: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly config: ClaudeConfig) {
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

  private async call(
    system: string,
    userText: string,
    tool: unknown,
    toolName: string,
  ): Promise<Record<string, unknown>> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await this.fetchImpl(API_URL, {
        method: 'POST',
        headers: this.buildHeaders(),
        signal: controller.signal,
        body: JSON.stringify({
          model: this.model,
          max_tokens: 1024,
          system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
          tools: [tool],
          tool_choice: { type: 'tool', name: toolName },
          messages: [{ role: 'user', content: userText }],
        }),
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`Claude API ${res.status}: ${body.slice(0, 200)}`);
      }
      const json = (await res.json()) as {
        content?: { type: string; name?: string; input?: unknown }[];
      };
      const block = (json.content ?? []).find((b) => b.type === 'tool_use' && b.name === toolName);
      if (!block || typeof block.input !== 'object' || block.input === null) {
        throw new Error('Claude API: 响应缺少结构化结果');
      }
      return block.input as Record<string, unknown>;
    } finally {
      clearTimeout(timer);
    }
  }

  async analyzeEntry({ rawText, date }: AnalyzeInput): Promise<AnalyzeResult> {
    return assembleAnalyze(
      await this.call(SYSTEM_ANALYZE, analyzeUserText(rawText, date), ANALYZE_TOOL, ANALYZE_TOOL.name),
    );
  }

  async generateGuidedQuestions(ctx: GuidedContext): Promise<string[]> {
    return assembleQuestions(
      await this.call(
        SYSTEM_GUIDED,
        guidedUserText(ctx.date, ctx.recentSummaries),
        QUESTIONS_TOOL,
        QUESTIONS_TOOL.name,
      ),
    );
  }

  async compileGuided({ date, answers }: GuidedCompileInput): Promise<AnalyzeResult> {
    return this.analyzeEntry({ rawText: answersToText(answers), date });
  }

  async generateReview(input: ReviewInput): Promise<ReviewResult> {
    return assembleReview(
      await this.call(SYSTEM_REVIEW, reviewUserText(input), REVIEW_TOOL, REVIEW_TOOL.name),
      input.period,
    );
  }

  async refineThemes({ newTags, existingThemes }: ThemeMergeInput): Promise<ThemeMergeResult> {
    if (newTags.length === 0 || existingThemes.length === 0) return { merges: [] };
    const input = await this.call(
      SYSTEM_THEME_MERGE,
      themeMergeUserText(newTags, existingThemes),
      THEME_MERGE_TOOL,
      THEME_MERGE_TOOL.name,
    );
    return assembleThemeMerge(input, new Set(newTags), new Set(existingThemes.map((t) => t.id)));
  }

  async explainConnection(input: ConnectionInput): Promise<ConnectionResult> {
    return assembleConnection(
      await this.call(
        SYSTEM_EXPLAIN_CONNECTION,
        connectionUserText(input),
        EXPLAIN_CONNECTION_TOOL,
        EXPLAIN_CONNECTION_TOOL.name,
      ),
    );
  }

  async chat({ messages, context }: ChatInput): Promise<string> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      // 静态教练设定加缓存;动态个人语境作为第二个 system block(不缓存)
      const system: { type: 'text'; text: string; cache_control?: { type: 'ephemeral' } }[] = [
        { type: 'text', text: SYSTEM_CHAT, cache_control: { type: 'ephemeral' } },
      ];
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
          messages: messages.map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`Claude API ${res.status}: ${body.slice(0, 200)}`);
      }
      const json = (await res.json()) as { content?: { type: string; text?: string }[] };
      const text = (json.content ?? [])
        .filter((b) => b.type === 'text')
        .map((b) => b.text ?? '')
        .join('')
        .trim();
      if (!text) throw new Error('Claude API: 回复为空');
      return text;
    } finally {
      clearTimeout(timer);
    }
  }
}
