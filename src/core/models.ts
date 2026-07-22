/**
 * 领域实体与常量。权威说明见 docs/02-data-model.md —— 改这里前先改文档。
 * 纯 TS,零 RN/Expo 依赖。
 */

// ── 分类(固定枚举,保序) ─────────────────────────────────────────────
export const CATEGORIES = [
  { key: 'learning', label: '学习成长', emoji: '📚', color: '#3B82F6' },
  { key: 'health', label: '健康运动', emoji: '💪', color: '#10B981' },
  { key: 'work', label: '工作事业', emoji: '💼', color: '#6366F1' },
  { key: 'relationship', label: '人际情感', emoji: '🤝', color: '#EC4899' },
  { key: 'mindset', label: '心态情绪', emoji: '🌿', color: '#14B8A6' },
  { key: 'habit', label: '习惯自律', emoji: '⏰', color: '#F59E0B' },
  { key: 'creativity', label: '创造表达', emoji: '🎨', color: '#A855F7' },
  { key: 'life', label: '生活其他', emoji: '✨', color: '#64748B' },
] as const;

export type Category = (typeof CATEGORIES)[number];
export type CategoryKey = Category['key'];

export const CATEGORY_KEYS = CATEGORIES.map((c) => c.key) as CategoryKey[];

const CATEGORY_MAP = Object.fromEntries(CATEGORIES.map((c) => [c.key, c])) as Record<
  CategoryKey,
  Category
>;

export function categoryOf(key: CategoryKey): Category {
  return CATEGORY_MAP[key] ?? CATEGORY_MAP.life;
}

export function isCategoryKey(value: string): value is CategoryKey {
  return value in CATEGORY_MAP;
}

// ── 进步点 / 记录 ─────────────────────────────────────────────────────
export type Magnitude = 1 | 2 | 3;

export type ProgressPoint = {
  id: string;
  text: string;
  category: CategoryKey;
  magnitude: Magnitude;
  tags: string[];
};

/** 分析器返回的进步点(尚无 id;id 由 core 在落库时赋予)。 */
export type DraftProgressPoint = Omit<ProgressPoint, 'id'>;

export type EntrySource = 'freeText' | 'guided';
/** 哪个分析器产出的:claude/deepseek/custom 都是「真·AI」,heuristic 是本地兜底。 */
export type AnalyzedBy = 'claude' | 'deepseek' | 'custom' | 'heuristic';
export type Mood = 1 | 2 | 3 | 4 | 5;

export type EntryAnalysis = {
  summary: string;
  encouragement: string;
  highlight?: string;
  score: number; // 0-100,由 scoring.ts 计算
};

export type Entry = {
  id: string;
  date: string; // 本地 YYYY-MM-DD
  createdAt: string; // ISO
  updatedAt: string; // ISO
  rawText: string;
  source: EntrySource;
  mood?: Mood;
  progressPoints: ProgressPoint[];
  analysis: EntryAnalysis;
  analyzedBy: AnalyzedBy;
};

// ── 聚合(计算得出) ───────────────────────────────────────────────────
export type DailyLog = {
  date: string;
  entries: Entry[];
  score: number;
  pointCount: number;
  categoryCounts: Record<CategoryKey, number>;
};

export type Streak = {
  current: number;
  longest: number;
  lastActiveDate: string | null;
};

// ── 主题(成长 Wiki 的稳定节点) ───────────────────────────────────────
/** 主题别名的来源:确定性同义词表 / AI 归并建议 / 用户手动(预留)。 */
export type ThemeSource = 'alias' | 'ai' | 'manual';

/**
 * 主题 = 把零散标签(跑步/晨跑/夜跑)归并后的稳定概念,是成长 Wiki 的节点。
 * 落库持久化(dp:themes),id 一经创建永不变。统计字段(count/days/first/last/category)
 * 由 syncThemes 从 entries 全量重算,保证不漂移;身份字段(id/aliases/source)则跨重算保留。
 */
export type Theme = {
  id: string; // 稳定 id(内容派生,见 core/themes.ts),永不变
  canonicalName: string; // 规范展示名,如「跑步」「读书」
  aliases: string[]; // 归入此主题的所有原始标签/变体(含规范名),去重有序 —— 单一事实源
  category: CategoryKey; // 多数票类别(用于上色),随重算更新
  count: number; // 携带此主题的标签出现次数(对齐旧 GraphNode.weight)
  days: number; // 出现过的不同日期数(衡量「坚持」)
  firstDate: string; // 最早出现 YYYY-MM-DD
  lastDate: string; // 最近出现
  source: ThemeSource; // 该主题别名「最后一次扩充」的来源
  createdAt: string; // ISO
  updatedAt: string; // ISO
};

// ── 连接解读(成长 Wiki 的「边」的意义) ───────────────────────────────
/** 解读的来源:真·AI 生成 / 离线确定性兜底。 */
export type EdgeInsightSource = 'ai' | 'heuristic';

/**
 * 连接解读 = 对「两个主题为什么常一起出现、你在形成什么模式」的一段解读。
 * 按需生成、落库缓存(dp:edge_insights),不每次重算(对齐主题模型铁律)。
 * aId/bId 用规范序(aId < bId,与 graph.ts edgeKey 一致),便于稳定查缓存。
 */
export type EdgeInsight = {
  aId: string; // 主题 id(规范序较小者)
  bId: string; // 主题 id(规范序较大者)
  text: string; // 解读正文
  basis: number; // 生成时的共现次数;之后共现明显增长可提示「重新解读」
  source: EdgeInsightSource;
  createdAt: string; // ISO
  updatedAt: string; // ISO
};

// ── 设置 ─────────────────────────────────────────────────────────────
export type ThemePref = 'system' | 'light' | 'dark';

/** AI 供应商:claude 走 Anthropic;deepseek 与 custom 都走 OpenAI 兼容接口。 */
export type AiProvider = 'claude' | 'deepseek' | 'custom';

export type Settings = {
  reminder: { enabled: boolean; hour: number; minute: number };
  theme: ThemePref;
  onboarded: boolean;
  /** 当前选用的 AI 供应商;每个供应商的 key 各自存在 SecureStore。 */
  aiProvider: AiProvider;
  claudeModel: string; // Claude 模型(如 claude-haiku-4-5）
  deepseekModel: string; // DeepSeek 模型(deepseek-chat / deepseek-reasoner）
  customBaseUrl: string; // 自定义:OpenAI 兼容服务的 Base URL(空=未配置）
  customModel: string; // 自定义:模型名(空=未配置）
};

export const DEFAULT_SETTINGS: Settings = {
  reminder: { enabled: false, hour: 21, minute: 0 },
  theme: 'system',
  onboarded: false,
  aiProvider: 'claude',
  claudeModel: 'claude-haiku-4-5-20251001',
  deepseekModel: 'deepseek-v4-flash',
  customBaseUrl: '',
  customModel: '',
};

// ── 导出/导入 ─────────────────────────────────────────────────────────
// v2:新增主题层(dp:themes)。老数据(无 themes)首次读取时由 core/themes 懒迁移回填。
// v3:新增连接解读(dp:edge_insights)。无迁移——空默认即可,老文件缺此字段照常导入。
// v4:新增会员权益(dp:entitlement)。无迁移——空默认=免费;权益绑设备/账号,不进导出。
export const SCHEMA_VERSION = 4;

export type ExportBundle = {
  schemaVersion: number;
  exportedAt: string;
  entries: Entry[];
  settings: Settings;
  themes?: Theme[]; // 可选:兼容 v1 老导出文件(缺此字段时导入后从 entries 回填)
  edgeInsights?: EdgeInsight[]; // 可选:兼容 v2 及更早老文件(缺此字段=无解读)
};

// ── 工具 ─────────────────────────────────────────────────────────────
let idCounter = 0;
/** 本地唯一 id(非加密强度,够用)。 */
export function newId(prefix = 'e'): string {
  idCounter = (idCounter + 1) % 1_000_000;
  const t = Date.now().toString(36);
  const r = Math.floor(Math.random() * 0xffffff).toString(36);
  return `${prefix}_${t}${r}${idCounter.toString(36)}`;
}

export function emptyCategoryCounts(): Record<CategoryKey, number> {
  return Object.fromEntries(CATEGORY_KEYS.map((k) => [k, 0])) as Record<CategoryKey, number>;
}

/** 进步点文本展示上限(两种分析器统一)。 */
export const MAX_POINT_TEXT = 60;

export function truncatePointText(s: string): string {
  return s.length > MAX_POINT_TEXT ? `${s.slice(0, MAX_POINT_TEXT - 1)}…` : s;
}
