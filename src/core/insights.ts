/**
 * 连接解读层:给「两个主题为什么常一起出现」一段有意义的解读。
 *
 *  - 证据(coOccurrencesOf):两主题在同一条记录内共现的真实事实(哪天、各记了什么),
 *    既喂给 AI,也给离线兜底拼话——保证解读「有据可依、不编造」。
 *  - 缓存(edgePairKey/findEdgeInsight):按规范序键查落库解读,不每次重算(主题模型铁律)。
 *  - 离线兜底(describeConnection):无 key 时也有一段确定性、温暖的话,不留白 UI。
 *
 * 纯 TS,零 RN/Expo 依赖;时间戳/today 由调用方注入以保持确定性、可单测。
 */
import type { EdgeInsight, Entry, Theme } from './models';
import { normalizeTag } from './themes';

/** 两主题 id 的规范序键(aId < bId,与 graph.ts edgeKey 同序,保证缓存查得中)。 */
export function edgePairKey(aId: string, bId: string): string {
  return aId < bId ? `${aId}|${bId}` : `${bId}|${aId}`;
}

/** 查某对主题已落库的解读;查不中(含悬空)返回 null。 */
export function findEdgeInsight(
  insights: EdgeInsight[],
  aId: string,
  bId: string,
): EdgeInsight | null {
  const key = edgePairKey(aId, bId);
  return insights.find((i) => edgePairKey(i.aId, i.bId) === key) ?? null;
}

/** 主题的别名匹配集(归一后,含规范名)。 */
function aliasSet(theme: Theme): Set<string> {
  const set = new Set<string>();
  for (const a of theme.aliases) {
    const n = normalizeTag(a);
    if (n) set.add(n);
  }
  return set;
}

/** 一条进步点是否命中某主题的别名集。 */
function pointHits(point: { tags?: unknown }, alias: Set<string>): boolean {
  const tags = Array.isArray(point?.tags) ? point.tags : [];
  return tags.some((t) => {
    const n = normalizeTag(t);
    return !!n && alias.has(n);
  });
}

export type CoOccurrence = { date: string; aText: string; bText: string };

/**
 * 找出两主题在**同一条记录内共现**的证据:该记录里既有归属 A 的进步点、又有归属 B 的,
 * 各取一条代表文本。按日期倒序(最近在前)。用于喂 AI 与离线兜底拼话。
 * 防御性:容忍缺失/畸形数据,绝不抛错。
 */
export function coOccurrencesOf(entries: Entry[], themeA: Theme, themeB: Theme): CoOccurrence[] {
  const aliasA = aliasSet(themeA);
  const aliasB = aliasSet(themeB);
  const out: CoOccurrence[] = [];
  for (const entry of entries) {
    const points = Array.isArray(entry?.progressPoints) ? entry.progressPoints : [];
    const date = typeof entry?.date === 'string' ? entry.date : '';
    const aPoint = points.find((p) => p && pointHits(p, aliasA));
    const bPoint = points.find((p) => p && pointHits(p, aliasB) && p !== aPoint);
    if (aPoint && bPoint) {
      out.push({ date, aText: aPoint.text, bText: bPoint.text });
    }
  }
  out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)); // 最近在前
  return out;
}

function monthDayCN(key: string): string {
  const [, m, d] = key.split('-').map(Number);
  return Number.isFinite(m) && Number.isFinite(d) ? `${m}月${d}日` : key;
}

/**
 * 确定性「连接解读」兜底:基于真实共现证据(天数/次数/最近一次)拼一段温暖、不浮夸的话。
 * occ 为空时也有兜底句(不留白)。无 key、或 AI 失败时使用。
 * 取主题「规范名」字符串(而非整个 Theme),便于 heuristic 分析器与 app-context 共用。
 */
export function describeConnection(a: string, b: string, occ: CoOccurrence[]): string {
  if (occ.length === 0) {
    return `「${a}」和「${b}」曾经一起出现过——留意它们下次是否又结伴而来。`;
  }
  const days = new Set(occ.map((o) => o.date).filter(Boolean)).size;
  const times = occ.length;
  const last = occ[0]?.date ? monthDayCN(occ[0].date) : '';
  const head =
    days > 1
      ? `你在 ${days} 天里、共 ${times} 次同时记录了「${a}」和「${b}」。`
      : `你在同一天里记录了「${a}」和「${b}」。`;
  const lastLine = last ? `最近的一次是 ${last}。` : '';
  const tail =
    times >= 3
      ? '它们正一起长成你的一种节奏——你在同一段时间里同时照顾着这两件事。'
      : '这次同行也许是巧合,也许是某种默契的开始。';
  return `${head}${lastLine}${tail}`;
}

/**
 * 解读是否「过时」:自生成以来共现明显增长(至少多 3 次)→ 可提示「重新解读」。
 * currentWeight = 当前共现次数(取自 graph 边权重或 coOccurrencesOf 长度)。
 */
export function staleInsight(insight: EdgeInsight, currentWeight: number): boolean {
  return currentWeight - insight.basis >= 3;
}
