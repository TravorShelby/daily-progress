/** 把 Entry[] 聚合成按天的 DailyLog[]。计算得出,不入库。 */
import {
  type CategoryKey,
  type DailyLog,
  type Entry,
  type ProgressPoint,
  emptyCategoryCounts,
  isCategoryKey,
} from './models';
import { scorePoints } from './scoring';

export function groupByDate(entries: Entry[]): Map<string, Entry[]> {
  const map = new Map<string, Entry[]>();
  for (const e of entries) {
    const list = map.get(e.date);
    if (list) list.push(e);
    else map.set(e.date, [e]);
  }
  return map;
}

export function allPoints(entries: Entry[]): ProgressPoint[] {
  // 防御:容忍缺失/畸形的 progressPoints,绝不让渲染期崩溃
  return entries.flatMap((e) => (Array.isArray(e?.progressPoints) ? e.progressPoints : [])).filter(Boolean);
}

/** 单日聚合:分数对当天「合并后的所有进步点」整体计算(多次记录不线性膨胀)。 */
export function buildDailyLog(date: string, entries: Entry[]): DailyLog {
  const points = allPoints(entries);
  const categoryCounts = emptyCategoryCounts();
  for (const p of points) if (p && isCategoryKey(p.category)) categoryCounts[p.category] += 1;
  return {
    date,
    entries,
    score: scorePoints(points),
    pointCount: points.length,
    categoryCounts,
  };
}

/** 所有记录 → DailyLog[](按日期升序)。 */
export function buildDailyLogs(entries: Entry[]): DailyLog[] {
  const grouped = groupByDate(entries);
  return [...grouped.keys()]
    .sort()
    .map((date) => buildDailyLog(date, grouped.get(date)!));
}

/** 各类别累计进步点数(用于占比图)。 */
export function categoryTotals(entries: Entry[]): Record<CategoryKey, number> {
  const counts = emptyCategoryCounts();
  for (const p of allPoints(entries)) counts[p.category] += 1;
  return counts;
}
