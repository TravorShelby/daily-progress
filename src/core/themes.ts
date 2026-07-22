/**
 * 主题层:把零散标签归并成稳定主题(成长 Wiki 的节点)。
 *
 * 两层归并:
 *  1. 离线确定性(本文件):靠同义词表(theme-aliases.ts)把「晨跑/夜跑」归到「跑步」。
 *     零 AI、零网络、确定性、可单测 —— 无 key 也完整可用。
 *  2. AI 保守精炼(analyzer 侧,后续阶段):把没进表的新词补并到已有主题,不建抽象概念。
 *
 * 铁律:主题 id 内容派生、稳定不变;身份(id/aliases/source)跨重算保留,
 * 统计(count/days/first/last/category)由 syncThemes 从 entries 全量重算,不漂移。
 *
 * 纯 TS,零 RN/Expo 依赖;时间戳由调用方传入以保持确定性。
 */
import { diffDays } from './date';
import {
  type CategoryKey,
  CATEGORY_KEYS,
  type Entry,
  isCategoryKey,
  type ProgressPoint,
  type Theme,
} from './models';
import { ALIAS_TO_CANONICAL } from './theme-aliases';
import { hashString } from './util';

/** 标签归一化:trim + 长度约束(与 graph.ts 同规则,后续 graph.ts 复用本函数)。 */
export function normalizeTag(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const t = raw.trim();
  return t.length > 0 && t.length <= 24 ? t : null;
}

/** 取多数票类别;平局按 CATEGORY_KEYS 顺序在前者(与 graph.ts dominantCategory 一致)。 */
function dominantCategory(votes: Map<CategoryKey, number>): CategoryKey {
  let best: CategoryKey = 'life';
  let bestCount = -1;
  for (const k of CATEGORY_KEYS) {
    const c = votes.get(k) ?? 0;
    if (c > bestCount) {
      bestCount = c;
      best = k;
    }
  }
  return best;
}

/**
 * 标签 → 规范名(确定性)。命中同义词表则返回规范名;否则返回归一后的标签自身。
 * 空/畸形返回空串。
 */
export function canonicalizeTag(tag: string): string {
  const n = normalizeTag(tag);
  if (!n) return '';
  return ALIAS_TO_CANONICAL.get(n) ?? n;
}

/** 内容派生的稳定主题 id;碰撞时按已用集合确定性加后缀。 */
function makeThemeId(canonicalName: string, taken: Set<string>): string {
  const base = `t_${hashString(canonicalName).toString(36)}`;
  if (!taken.has(base)) return base;
  let i = 2;
  while (taken.has(`${base}_${i}`)) i++;
  return `${base}_${i}`;
}

/** 别名(归一后)→ themeId 的反查表,遍历所有主题的 aliases 构建。 */
export function buildTagIndex(themes: Theme[]): Map<string, string> {
  const idx = new Map<string, string>();
  for (const t of themes) {
    for (const a of t.aliases) {
      const n = normalizeTag(a);
      if (n && !idx.has(n)) idx.set(n, t.id);
    }
  }
  return idx;
}

/** 给定原始标签,找它应归入的主题;找不到返回 null。纯查表,无副作用。 */
export function resolveTheme(
  tag: string,
  tagIndex: Map<string, string>,
  themes: Theme[],
): Theme | null {
  const n = normalizeTag(tag);
  if (!n) return null;
  const id = tagIndex.get(n);
  if (id) return themes.find((t) => t.id === id) ?? null;
  const canonical = canonicalizeTag(n);
  return themes.find((t) => t.canonicalName === canonical) ?? null;
}

type Acc = {
  canonical: string;
  count: number;
  votes: Map<CategoryKey, number>;
  days: Set<string>;
  first: string;
  last: string;
  aliases: Set<string>;
};

function byDateAsc(a: Entry, b: Entry): number {
  const da = a?.date ?? '';
  const db = b?.date ?? '';
  return da < db ? -1 : da > db ? 1 : 0;
}

/**
 * 从 entries 全量(重)建主题:统计精确重算,身份/别名/来源尽量从 existing 保留。
 * 确定性:给定相同 entries + existing + now,输出恒定(id 内容派生,遍历有序)。
 * 防御性:容忍缺失/畸形的 progressPoints 与 tags,绝不抛错。
 *
 * @param existing 已有主题(保留其稳定 id、AI/手动补充的 aliases、createdAt);首次迁移传 []。
 * @param now      ISO 时间戳,由调用方注入(保持 core 纯净、测试可控)。
 */
export function syncThemes(entries: Entry[], existing: Theme[], now: string): Theme[] {
  // 动态别名索引:优先用已有主题的 aliases(含 AI 归并结果),再退回静态同义词表。
  const dynIndex = new Map<string, string>(); // normalizedTag -> canonicalName
  for (const t of existing) {
    for (const a of t.aliases) {
      const n = normalizeTag(a);
      if (n && !dynIndex.has(n)) dynIndex.set(n, t.canonicalName);
    }
  }
  const resolveCanonical = (n: string): string =>
    dynIndex.get(n) ?? ALIAS_TO_CANONICAL.get(n) ?? n;

  const accs = new Map<string, Acc>();
  for (const entry of [...entries].sort(byDateAsc)) {
    const date = typeof entry?.date === 'string' ? entry.date : '';
    const points = Array.isArray(entry?.progressPoints) ? entry.progressPoints : [];
    for (const p of points) {
      if (!p) continue;
      const cat: CategoryKey = isCategoryKey(p.category as string) ? p.category : 'life';
      const tags = Array.isArray(p.tags) ? p.tags : [];
      for (const raw of tags) {
        const n = normalizeTag(raw);
        if (!n) continue;
        const canonical = resolveCanonical(n);
        let acc = accs.get(canonical);
        if (!acc) {
          acc = {
            canonical,
            count: 0,
            votes: new Map(),
            days: new Set(),
            first: date,
            last: date,
            aliases: new Set(),
          };
          accs.set(canonical, acc);
        }
        acc.count += 1;
        acc.votes.set(cat, (acc.votes.get(cat) ?? 0) + 1);
        acc.aliases.add(n);
        if (date) {
          acc.days.add(date);
          if (!acc.first || date < acc.first) acc.first = date;
          if (!acc.last || date > acc.last) acc.last = date;
        }
      }
    }
  }

  const existingByCanon = new Map(existing.map((t) => [t.canonicalName, t]));
  const takenIds = new Set<string>();
  const result: Theme[] = [];

  // 规范名排序,保证 id 分配与输出顺序确定性
  for (const canonical of [...accs.keys()].sort()) {
    const acc = accs.get(canonical) as Acc;
    const prev = existingByCanon.get(canonical);
    const aliases = new Set<string>(prev?.aliases ?? []);
    aliases.add(canonical);
    for (const a of acc.aliases) aliases.add(a);
    const id = prev?.id ?? makeThemeId(canonical, takenIds);
    takenIds.add(id);
    result.push({
      id,
      canonicalName: canonical,
      aliases: [...aliases].sort(),
      category: dominantCategory(acc.votes),
      count: acc.count,
      days: acc.days.size,
      firstDate: acc.first,
      lastDate: acc.last,
      source: prev?.source ?? 'alias',
      createdAt: prev?.createdAt ?? now,
      updatedAt: now,
    });
  }
  return result;
}

/** 首次从 entries 一次性构建初始主题(迁移/回填用)= 无已有主题的全量构建。 */
export function deriveThemes(entries: Entry[], now: string): Theme[] {
  return syncThemes(entries, [], now);
}

// ── 主题详情页用的派生数据(纯函数,可单测) ──────────────────────────────
export type ThemeProgress = { entryId: string; date: string; point: ProgressPoint };

/**
 * 找出所有归属此主题的进步点(按 theme.aliases 匹配 tag),按日期倒序(最近在前)。
 * 供详情页「相关记录 / 最近一次进步」。
 */
export function progressForTheme(entries: Entry[], theme: Theme): ThemeProgress[] {
  const alias = new Set<string>();
  for (const a of theme.aliases) {
    const n = normalizeTag(a);
    if (n) alias.add(n);
  }
  const out: ThemeProgress[] = [];
  for (const entry of entries) {
    const points = Array.isArray(entry?.progressPoints) ? entry.progressPoints : [];
    const date = typeof entry?.date === 'string' ? entry.date : '';
    for (const p of points) {
      if (!p) continue;
      const tags = Array.isArray(p.tags) ? p.tags : [];
      const hit = tags.some((t) => {
        const n = normalizeTag(t);
        return !!n && alias.has(n);
      });
      if (hit) out.push({ entryId: entry.id, date, point: p });
    }
  }
  out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)); // 最近在前
  return out;
}

/**
 * 找出这条记录触达的**去重主题**(按进步点 tag 首次出现顺序)。
 * 供首页保存反馈显示「这次记录喂养了哪些主题」。防御性容忍畸形 tags。
 */
export function themesForEntry(entry: Entry, themes: Theme[]): Theme[] {
  const idx = buildTagIndex(themes);
  const seen = new Set<string>();
  const out: Theme[] = [];
  const points = Array.isArray(entry?.progressPoints) ? entry.progressPoints : [];
  for (const p of points) {
    if (!p) continue;
    const tags = Array.isArray(p.tags) ? p.tags : [];
    for (const raw of tags) {
      const t = resolveTheme(raw, idx, themes);
      if (t && !seen.has(t.id)) {
        seen.add(t.id);
        out.push(t);
      }
    }
  }
  return out;
}

function monthDayCN(key: string): string {
  const [, m, d] = key.split('-').map(Number);
  return Number.isFinite(m) && Number.isFinite(d) ? `${m}月${d}日` : key;
}

/**
 * 确定性「变化总结」:基于统计 + 与 today 的间隔判断趋势(讲变化,不讲静态快照)。
 * today 由调用方注入以保持确定性、可单测。
 */
export function summarizeThemeChange(theme: Theme, today: string): string {
  const { canonicalName, count, days, firstDate, lastDate } = theme;
  if (count === 0) return `「${canonicalName}」还在等你的第一次记录。`;
  const base = `你在「${canonicalName}」上记录了 ${count} 次、坚持了 ${days} 天。`;
  const span =
    firstDate && lastDate && firstDate !== lastDate
      ? `从 ${monthDayCN(firstDate)} 一路记到 ${monthDayCN(lastDate)}。`
      : '';
  const gap = lastDate ? diffDays(today, lastDate) : Number.POSITIVE_INFINITY;
  const trend =
    gap <= 7
      ? '最近还在继续,这条线正长得越来越粗。'
      : gap <= 30
        ? '最近有点放缓,回来记一笔就能接上。'
        : '有阵子没出现了——也许可以再拾起它。';
  return `${base}${span}${trend}`;
}

/**
 * 找出「没进静态同义词表、且仍自成一个主题」的新词 —— AI 精炼阶段的候选。
 * 已被(AI/手动)折叠进别的主题的词会被排除,避免重复建议。
 */
export function findUnthemedTags(entries: Entry[], themes: Theme[]): string[] {
  const index = buildTagIndex(themes);
  const canonById = new Map(themes.map((t) => [t.id, t.canonicalName]));
  const out = new Set<string>();
  for (const entry of entries) {
    const points = Array.isArray(entry?.progressPoints) ? entry.progressPoints : [];
    for (const p of points) {
      if (!p) continue;
      const tags = Array.isArray(p.tags) ? p.tags : [];
      for (const raw of tags) {
        const n = normalizeTag(raw);
        if (!n) continue;
        if (ALIAS_TO_CANONICAL.has(n)) continue; // 静态表已知,跳过
        const id = index.get(n);
        if (id && canonById.get(id) !== n) continue; // 已折叠进别的主题
        out.add(n);
      }
    }
  }
  return [...out].sort();
}
