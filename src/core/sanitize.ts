/**
 * 把不可信来源(导入文件、可能损坏的存储)的数据清洗成合法 Entry。
 * 任何不合法的条目/进步点被丢弃或回退默认值,保证下游聚合/渲染绝不因畸形数据崩溃。
 */
import { isDateKey } from './date';
import type { ChatMessage } from './analyzer';
import {
  type Entitlement,
  type EntitlementSource,
  FREE_ENTITLEMENT,
  type Tier,
} from './entitlement';
import {
  type AnalyzedBy,
  type CategoryKey,
  type EdgeInsight,
  type EdgeInsightSource,
  type Entry,
  type EntrySource,
  type Magnitude,
  type Mood,
  type ProgressPoint,
  type Theme,
  type ThemeSource,
  isCategoryKey,
  newId,
  truncatePointText,
} from './models';

function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

function coercePoint(raw: unknown): ProgressPoint | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const text = str(r.text).trim();
  if (!text) return null;
  const category: CategoryKey = isCategoryKey(str(r.category)) ? (r.category as CategoryKey) : 'life';
  const mag = Math.round(Number(r.magnitude));
  const magnitude = (mag >= 1 && mag <= 3 ? mag : 1) as Magnitude;
  const tags = Array.isArray(r.tags)
    ? r.tags.filter((t): t is string => typeof t === 'string').slice(0, 5)
    : [];
  return { id: str(r.id) || newId('p'), text: truncatePointText(text), category, magnitude, tags };
}

export function coerceEntry(raw: unknown): Entry | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const date = str(r.date);
  if (!isDateKey(date)) return null;

  const progressPoints = Array.isArray(r.progressPoints)
    ? r.progressPoints.map(coercePoint).filter((p): p is ProgressPoint => p !== null)
    : [];

  const createdAt = str(r.createdAt) || new Date().toISOString();
  const analysisRaw =
    r.analysis && typeof r.analysis === 'object' ? (r.analysis as Record<string, unknown>) : {};
  const scoreNum = Number(analysisRaw.score);
  const source: EntrySource = r.source === 'guided' ? 'guided' : 'freeText';
  // 保留真·AI 来源(claude/deepseek/custom);未知值回退 heuristic
  const by = str(r.analyzedBy);
  const analyzedBy: AnalyzedBy =
    by === 'claude' || by === 'deepseek' || by === 'custom' ? by : 'heuristic';
  const moodNum = Number(r.mood);
  const mood: Mood | undefined =
    moodNum >= 1 && moodNum <= 5 ? (Math.round(moodNum) as Mood) : undefined;

  return {
    id: str(r.id) || newId('e'),
    date,
    createdAt,
    updatedAt: str(r.updatedAt) || createdAt,
    rawText: str(r.rawText),
    source,
    mood,
    progressPoints,
    analysis: {
      summary: str(analysisRaw.summary),
      encouragement: str(analysisRaw.encouragement),
      highlight: typeof analysisRaw.highlight === 'string' ? analysisRaw.highlight : undefined,
      score: Number.isFinite(scoreNum) ? scoreNum : 0,
    },
    analyzedBy,
  };
}

export function sanitizeEntries(raw: unknown): Entry[] {
  if (!Array.isArray(raw)) return [];
  return raw.map(coerceEntry).filter((e): e is Entry => e !== null);
}

function num(v: unknown, fallback = 0): number {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

export function coerceTheme(raw: unknown): Theme | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const canonicalName = str(r.canonicalName).trim();
  if (!canonicalName) return null; // 无规范名的主题无意义,丢弃

  // 别名:过滤非字符串、trim、去空、去重,并保证含规范名
  const aliasSet = new Set<string>([canonicalName]);
  if (Array.isArray(r.aliases)) {
    for (const a of r.aliases) {
      if (typeof a !== 'string') continue;
      const t = a.trim();
      if (t) aliasSet.add(t);
    }
  }
  const category: CategoryKey = isCategoryKey(str(r.category)) ? (r.category as CategoryKey) : 'life';
  const source: ThemeSource =
    r.source === 'ai' || r.source === 'manual' ? (r.source as ThemeSource) : 'alias';
  const createdAt = str(r.createdAt) || new Date().toISOString();
  const firstDate = isDateKey(str(r.firstDate)) ? str(r.firstDate) : '';
  const lastDate = isDateKey(str(r.lastDate)) ? str(r.lastDate) : '';

  return {
    id: str(r.id) || newId('t'),
    canonicalName: truncatePointText(canonicalName),
    aliases: [...aliasSet].sort(),
    category,
    count: num(r.count),
    days: num(r.days),
    firstDate,
    lastDate,
    source,
    createdAt,
    updatedAt: str(r.updatedAt) || createdAt,
  };
}

/** 清洗主题数组:丢弃畸形项,并按 id 去重(保留先出现者)。 */
export function sanitizeThemes(raw: unknown): Theme[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: Theme[] = [];
  for (const item of raw) {
    const t = coerceTheme(item);
    if (!t || seen.has(t.id)) continue;
    seen.add(t.id);
    out.push(t);
  }
  return out;
}

export function coerceEdgeInsight(raw: unknown): EdgeInsight | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  let aId = str(r.aId).trim();
  let bId = str(r.bId).trim();
  const text = str(r.text).trim();
  if (!aId || !bId || aId === bId || !text) return null; // 缺端点/自环/空文本 → 丢弃
  if (aId > bId) [aId, bId] = [bId, aId]; // 规范序(与 graph edgeKey / edgePairKey 一致)
  const source: EdgeInsightSource = r.source === 'ai' ? 'ai' : 'heuristic';
  const createdAt = str(r.createdAt) || new Date().toISOString();
  return {
    aId,
    bId,
    text,
    basis: num(r.basis),
    source,
    createdAt,
    updatedAt: str(r.updatedAt) || createdAt,
  };
}

const ENTITLEMENT_SOURCES: EntitlementSource[] = ['none', 'purchase', 'promo', 'dev'];

/**
 * 清洗权益对象:任一字段非法 → 回退免费默认。权益敏感,宁可降级也不放行畸形数据。
 * 始终返回合法 Entitlement(不返回 null)。
 */
export function coerceEntitlement(raw: unknown): Entitlement {
  if (!raw || typeof raw !== 'object') return { ...FREE_ENTITLEMENT };
  const r = raw as Record<string, unknown>;
  const tier: Tier = r.tier === 'pro' ? 'pro' : 'free';
  const source: EntitlementSource = ENTITLEMENT_SOURCES.includes(r.source as EntitlementSource)
    ? (r.source as EntitlementSource)
    : 'none';
  const expiresAt = typeof r.expiresAt === 'string' ? r.expiresAt : null;
  const updatedAt = str(r.updatedAt) || FREE_ENTITLEMENT.updatedAt;
  return { tier, source, expiresAt, updatedAt };
}

export function coerceChatMessage(raw: unknown): ChatMessage | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const role = r.role === 'user' || r.role === 'assistant' ? r.role : null;
  const content = str(r.content).trim();
  if (!role || !content) return null; // 非法 role 或空内容 → 丢弃
  return { role, content };
}

/** 清洗聊天记录:丢弃畸形项(非法 role / 空内容),保序。 */
export function sanitizeChatMessages(raw: unknown): ChatMessage[] {
  if (!Array.isArray(raw)) return [];
  return raw.map(coerceChatMessage).filter((m): m is ChatMessage => m !== null);
}

/** 清洗连接解读数组:丢弃畸形项,按规范序主题对去重(保留先出现者)。 */
export function sanitizeEdgeInsights(raw: unknown): EdgeInsight[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: EdgeInsight[] = [];
  for (const item of raw) {
    const i = coerceEdgeInsight(item);
    if (!i) continue;
    const key = `${i.aId}|${i.bId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(i);
  }
  return out;
}
