/**
 * OpenAI 兼容(/chat/completions)分析器:覆盖 DeepSeek 及任意 OpenAI 兼容服务
 * (OpenAI / Kimi / 通义 / 本地 Ollama 等)。用 JSON 模式拿结构化输出,**失败抛错**
 * 由 AnalyzerService 回退兜底。提示词/校验/组装与 Claude 路径共享(analyzer-shared.ts)。
 * 纯 TS,零 RN/Expo 依赖。设计见 docs/03-ai-design.md。
 *
 * 注:fetch 经 boundFetch 调用(原生 fetch 作为实例属性会在浏览器抛 Illegal invocation);
 *     DeepSeek 实测可从浏览器直连,web/native 均可用。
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
import type { AnalyzedBy } from './models';

/** OpenAI 兼容路径承担的供应商种类(Claude 走自己的 tool use,heuristic 是本地兜底)。 */
export type OpenAICompatibleKind = Exclude<AnalyzedBy, 'claude' | 'heuristic'>;

export const DEEPSEEK_BASE_URL = 'https://api.deepseek.com';
// DeepSeek V4(2026):deepseek-v4-flash(快/省)/ deepseek-v4-pro(强)。
// 旧名 deepseek-chat / deepseek-reasoner 于 2026/07/24 下线,工厂层会自动迁移到 V4 Flash。
export const DEFAULT_DEEPSEEK_MODEL = 'deepseek-v4-flash';
const LEGACY_DEEPSEEK_MODELS = new Set(['deepseek-chat', 'deepseek-reasoner']);

/** 把空值或将下线的旧模型名,解析为可用的 V4 模型。 */
export function resolveDeepseekModel(model: string): string {
  const t = model.trim();
  return !t || LEGACY_DEEPSEEK_MODELS.has(t) ? DEFAULT_DEEPSEEK_MODEL : t;
}

export type OpenAICompatibleConfig = {
  kind: OpenAICompatibleKind;
  apiKey: string;
  baseUrl: string;
  model: string;
  timeoutMs?: number;
  /** 注入用于测试。 */
  fetchImpl?: typeof fetch;
};

// 无 tool schema,改在提示词里明确要求纯 JSON;配合 response_format 提升成功率。
const ANALYZE_JSON_HINT = `

只输出一个 JSON 对象(不要 markdown 代码块、不要多余文字),结构:
{"progressPoints":[{"text":"一条具体进步","category":"learning","magnitude":1,"tags":["关键词"]}],"summary":"一句话小结","encouragement":"温暖具体的鼓励","highlight":"当天最亮的一条"}
category 只能取:learning, health, work, relationship, mindset, habit, creativity, life。magnitude 取 1、2 或 3。`;

const QUESTIONS_JSON_HINT = `

只输出一个 JSON 对象(不要 markdown 代码块、不要多余文字),结构:{"questions":["问题1","问题2","问题3"]}`;

const REVIEW_JSON_HINT = `

只输出一个 JSON 对象(不要 markdown 代码块、不要多余文字),结构:{"title":"标题","narrative":"一段温暖具体的成长回顾","highlights":["高光1","高光2"],"suggestion":"温柔可行的小建议"}`;

const THEME_MERGE_JSON_HINT = `

只输出一个 JSON 对象(不要 markdown 代码块、不要多余文字),结构:{"merges":[{"tag":"新词","themeId":"已有主题的id"}]}
themeId 必须来自给定的已有主题清单;没有可并的就返回 {"merges":[]}。`;

const EXPLAIN_CONNECTION_JSON_HINT = `

只输出一个 JSON 对象(不要 markdown 代码块、不要多余文字),结构:{"text":"2-3 句温暖、具体、基于证据的解读"}`;

/** baseUrl → 完整 chat/completions 端点(容忍尾斜杠、已带路径的情况)。 */
export function chatCompletionsEndpoint(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (/\/chat\/completions$/.test(trimmed)) return trimmed;
  return `${trimmed}/chat/completions`;
}

/** 从模型返回的文本里稳健提取 JSON 对象(容忍 ```json 围栏与前后多余文字)。 */
export function extractJsonObject(content: string): Record<string, unknown> {
  const stripped = content
    .trim()
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/, '')
    .trim();
  try {
    const obj = JSON.parse(stripped);
    if (obj && typeof obj === 'object') return obj as Record<string, unknown>;
  } catch {
    /* 退化:截取首尾大括号再试 */
  }
  const start = stripped.indexOf('{');
  const end = stripped.lastIndexOf('}');
  if (start >= 0 && end > start) {
    const obj = JSON.parse(stripped.slice(start, end + 1));
    if (obj && typeof obj === 'object') return obj as Record<string, unknown>;
  }
  throw new Error('AI 响应不是合法 JSON');
}

export class OpenAICompatibleAnalyzer implements ProgressAnalyzer {
  readonly kind: OpenAICompatibleKind;
  private readonly url: string;
  private readonly model: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly config: OpenAICompatibleConfig) {
    this.kind = config.kind;
    this.url = chatCompletionsEndpoint(config.baseUrl);
    this.model = config.model;
    this.timeoutMs = config.timeoutMs ?? 30_000;
    this.fetchImpl = config.fetchImpl ?? boundFetch;
  }

  /** 发一次 chat/completions,返回 message.content 文本。jsonMode 时要求 JSON 输出。 */
  private async complete(
    messages: { role: string; content: string }[],
    jsonMode: boolean,
  ): Promise<string> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const body: Record<string, unknown> = {
        model: this.model,
        max_tokens: 2048,
        temperature: 0.6,
        messages,
      };
      if (jsonMode) body.response_format = { type: 'json_object' };
      const res = await this.fetchImpl(this.url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${this.config.apiKey}`,
        },
        signal: controller.signal,
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        throw new Error(`${this.kind} API ${res.status}: ${errBody.slice(0, 200)}`);
      }
      const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
      const content = json.choices?.[0]?.message?.content;
      if (!content || !content.trim()) throw new Error(`${this.kind} API: 响应为空`);
      return content;
    } finally {
      clearTimeout(timer);
    }
  }

  private async call(system: string, userText: string): Promise<Record<string, unknown>> {
    const content = await this.complete(
      [
        { role: 'system', content: system },
        { role: 'user', content: userText },
      ],
      true,
    );
    return extractJsonObject(content);
  }

  async analyzeEntry({ rawText, date }: AnalyzeInput): Promise<AnalyzeResult> {
    return assembleAnalyze(
      await this.call(SYSTEM_ANALYZE + ANALYZE_JSON_HINT, analyzeUserText(rawText, date)),
    );
  }

  async generateGuidedQuestions(ctx: GuidedContext): Promise<string[]> {
    return assembleQuestions(
      await this.call(SYSTEM_GUIDED + QUESTIONS_JSON_HINT, guidedUserText(ctx.date, ctx.recentSummaries)),
    );
  }

  async compileGuided({ date, answers }: GuidedCompileInput): Promise<AnalyzeResult> {
    return this.analyzeEntry({ rawText: answersToText(answers), date });
  }

  async generateReview(input: ReviewInput): Promise<ReviewResult> {
    return assembleReview(
      await this.call(SYSTEM_REVIEW + REVIEW_JSON_HINT, reviewUserText(input)),
      input.period,
    );
  }

  async refineThemes({ newTags, existingThemes }: ThemeMergeInput): Promise<ThemeMergeResult> {
    if (newTags.length === 0 || existingThemes.length === 0) return { merges: [] };
    const input = await this.call(
      SYSTEM_THEME_MERGE + THEME_MERGE_JSON_HINT,
      themeMergeUserText(newTags, existingThemes),
    );
    return assembleThemeMerge(input, new Set(newTags), new Set(existingThemes.map((t) => t.id)));
  }

  async explainConnection(input: ConnectionInput): Promise<ConnectionResult> {
    return assembleConnection(
      await this.call(SYSTEM_EXPLAIN_CONNECTION + EXPLAIN_CONNECTION_JSON_HINT, connectionUserText(input)),
    );
  }

  async chat({ messages, context }: ChatInput): Promise<string> {
    const contextText = chatContextText(context);
    const system = contextText ? `${SYSTEM_CHAT}\n\n${contextText}` : SYSTEM_CHAT;
    const content = await this.complete(
      [{ role: 'system', content: system }, ...messages.map((m) => ({ role: m.role, content: m.content }))],
      false,
    );
    return content.trim();
  }
}
