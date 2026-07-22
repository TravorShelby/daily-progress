/**
 * 编排 primary(Claude)+ fallback(Heuristic):primary 失败自动回退,并**如实**报告
 * analyzedBy。UI/服务用这个,而不是直接用某个 analyzer。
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
import { dateKey } from './date';
import {
  type AnalyzedBy,
  type Entry,
  type EntryAnalysis,
  type EntrySource,
  type Mood,
  newId,
} from './models';
import { scorePoints } from './scoring';

export type AnalyzeOutcome = { result: AnalyzeResult; analyzedBy: AnalyzedBy };

export class AnalyzerService {
  constructor(
    private readonly primary: ProgressAnalyzer | null,
    private readonly fallback: ProgressAnalyzer,
  ) {}

  /** 当前是否启用了 AI(有可用 primary)。 */
  get usingAI(): boolean {
    return this.primary !== null;
  }

  private async withFallback<T>(
    fn: (a: ProgressAnalyzer) => Promise<T>,
  ): Promise<{ value: T; kind: AnalyzedBy }> {
    if (this.primary) {
      try {
        return { value: await fn(this.primary), kind: this.primary.kind };
      } catch (e) {
        // 不阻断:记录后回退兜底。带上 error 名(便于区分超时 AbortError / 鉴权 / 解析失败)
        const err = e as Error;
        console.warn(
          `[AnalyzerService] 主分析器(${this.primary.kind})失败,改用本地分析:`,
          err.name,
          err.message,
        );
      }
    }
    return { value: await fn(this.fallback), kind: this.fallback.kind };
  }

  async analyze(input: AnalyzeInput): Promise<AnalyzeOutcome> {
    const { value, kind } = await this.withFallback((a) => a.analyzeEntry(input));
    return { result: value, analyzedBy: kind };
  }

  async guidedQuestions(ctx: GuidedContext): Promise<string[]> {
    return (await this.withFallback((a) => a.generateGuidedQuestions(ctx))).value;
  }

  async compileGuided(input: GuidedCompileInput): Promise<AnalyzeOutcome> {
    const { value, kind } = await this.withFallback((a) => a.compileGuided(input));
    return { result: value, analyzedBy: kind };
  }

  async review(input: ReviewInput): Promise<ReviewResult> {
    return (await this.withFallback((a) => a.generateReview(input))).value;
  }

  async refineThemes(input: ThemeMergeInput): Promise<ThemeMergeResult> {
    // 没有新词或没有已有主题 → 无需归并,直接返回(不触发 AI 调用)
    if (input.newTags.length === 0 || input.existingThemes.length === 0) return { merges: [] };
    return (await this.withFallback((a) => a.refineThemes(input))).value;
  }

  async explainConnection(input: ConnectionInput): Promise<ConnectionResult> {
    // 无共现证据时不调 AI:直接走 heuristic 的确定性兜底(仍有话说,不留白)。
    if (input.evidence.length === 0) return this.fallback.explainConnection(input);
    // AI 失败时 withFallback 会退到 heuristic 的确定性文案。
    return (await this.withFallback((a) => a.explainConnection(input))).value;
  }

  async chat(input: ChatInput): Promise<string> {
    // 聊天是交互式的:配了 AI 就让错误**冒泡**(由 UI 给出可操作提示),
    // 而不是悄悄退回本地、弹出误导性的「去填 key」。没配 AI 时才用本地诚实回应。
    if (this.primary) return this.primary.chat(input);
    return this.fallback.chat(input);
  }
}

/**
 * 把一次分析结果组装成可落库的 Entry:为草稿进步点赋 id,并用 scoring 确定性算出分数。
 */
export function buildEntry(params: {
  rawText: string;
  result: AnalyzeResult;
  analyzedBy: AnalyzedBy;
  date?: string;
  source?: EntrySource;
  mood?: Mood;
  id?: string;
  now?: string;
}): Entry {
  const date = params.date ?? dateKey();
  const now = params.now ?? new Date().toISOString();
  const progressPoints = params.result.progressPoints.map((p) => ({ ...p, id: newId('p') }));
  const analysis: EntryAnalysis = {
    summary: params.result.summary,
    encouragement: params.result.encouragement,
    highlight: params.result.highlight,
    score: scorePoints(progressPoints),
  };
  return {
    id: params.id ?? newId('e'),
    date,
    createdAt: now,
    updatedAt: now,
    rawText: params.rawText,
    source: params.source ?? 'freeText',
    mood: params.mood,
    progressPoints,
    analysis,
    analyzedBy: params.analyzedBy,
  };
}
