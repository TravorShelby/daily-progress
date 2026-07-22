/**
 * ProgressAnalyzer:把自由文字 → 结构化进步分析。实现:
 *  - HeuristicAnalyzer:纯 TS 离线兜底(无 key 也完整可用)
 *  - ClaudeAnalyzer:用 Claude API(Anthropic tool use)增强
 *  - OpenAICompatibleAnalyzer:DeepSeek / 任意 OpenAI 兼容服务(JSON 模式)
 * 真·AI 失败时自动回退兜底。设计见 docs/03-ai-design.md。
 */
import type { AnalyzedBy, DailyLog, DraftProgressPoint } from './models';

export type AnalyzeInput = { rawText: string; date: string };

export type AnalyzeResult = {
  progressPoints: DraftProgressPoint[];
  summary: string;
  encouragement: string;
  highlight?: string;
};

export type GuidedContext = { date: string; recentSummaries?: string[] };
export type GuidedAnswer = { question: string; answer: string };
export type GuidedCompileInput = { date: string; answers: GuidedAnswer[] };

export type ReviewInput = {
  period: 'week' | 'month';
  rangeLabel: string;
  logs: DailyLog[];
};

export type ReviewResult = {
  title: string;
  narrative: string;
  highlights: string[];
  suggestion: string;
};

// ── 对话(「进步教练」) ─────────────────────────────────────────────────
export type ChatRole = 'user' | 'assistant';
export type ChatMessage = { role: ChatRole; content: string };

/** 注入给教练的个人语境(让对话基于真实记录,而非泛泛而谈)。 */
export type ChatContext = {
  streakCurrent?: number;
  recentSummaries?: string[];
  topCategories?: string[]; // 类别中文名
  /** 注入的当前时间(人类可读,如 "2026-07-04(周五)15:30")。让 AI 能理解「今天/本周」等相对时间。 */
  now?: string;
};

export type ChatInput = { messages: ChatMessage[]; context?: ChatContext };

// ── 主题精炼(把没进同义词表的新词,保守地并入已有主题) ──────────────────
export type ThemeMergeInput = {
  newTags: string[]; // 没被离线同义词表覆盖、仍自成一主题的新词
  existingThemes: { id: string; canonicalName: string }[]; // 只给 id+名,省 token
};
/** AI 只建议「把某新词并入某已有主题」;不建新主题、不删改。 */
export type ThemeMergeSuggestion = { tag: string; themeId: string };
export type ThemeMergeResult = { merges: ThemeMergeSuggestion[] };

// ── 连接解读(为什么两个主题常一起出现、在形成什么模式) ────────────────────
/** 一条共现证据:某天里两主题各记了什么(供 AI 有据可依、不编造)。 */
export type ConnectionEvidence = { date: string; aText: string; bText: string };
export type ConnectionInput = {
  themeA: string; // 主题 A 规范名
  themeB: string; // 主题 B 规范名
  evidence: ConnectionEvidence[]; // 真实共现证据(调用方裁到最近若干条)
};
/** 一段温暖、具体、基于证据的解读(2-3 句)。 */
export type ConnectionResult = { text: string };

export interface ProgressAnalyzer {
  readonly kind: AnalyzedBy;
  analyzeEntry(input: AnalyzeInput): Promise<AnalyzeResult>;
  generateGuidedQuestions(ctx: GuidedContext): Promise<string[]>;
  compileGuided(input: GuidedCompileInput): Promise<AnalyzeResult>;
  generateReview(input: ReviewInput): Promise<ReviewResult>;
  /** 多轮对话,返回教练的下一句回复。 */
  chat(input: ChatInput): Promise<string>;
  /** 把新词保守地并入已有主题(仅同义/变体,不新建、不抽象)。 */
  refineThemes(input: ThemeMergeInput): Promise<ThemeMergeResult>;
  /** 解读两主题为什么常一起出现、用户在形成什么模式(基于真实共现证据)。 */
  explainConnection(input: ConnectionInput): Promise<ConnectionResult>;
}
