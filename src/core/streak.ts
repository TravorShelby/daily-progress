/** 连续天数。规则见 docs/02-data-model.md#连续天数。 */
import { addDays, diffDays } from './date';
import type { Entry, Streak } from './models';

/**
 * @param activeDates 有记录的本地日键(可重复/乱序)
 * @param today       今天的日键
 */
export function computeStreak(activeDates: string[], today: string): Streak {
  const set = new Set(activeDates);
  if (set.size === 0) return { current: 0, longest: 0, lastActiveDate: null };

  const sorted = [...set].sort(); // 字典序 = 时间序
  const lastActiveDate = sorted[sorted.length - 1];

  // 最长连续段
  let longest = 1;
  let run = 1;
  for (let i = 1; i < sorted.length; i++) {
    run = diffDays(sorted[i], sorted[i - 1]) === 1 ? run + 1 : 1;
    if (run > longest) longest = run;
  }

  // 当前连续:今天有记录则从今天起;否则给一天宽限,从昨天起;再否则已断。
  let anchor: string | null = null;
  if (set.has(today)) anchor = today;
  else if (set.has(addDays(today, -1))) anchor = addDays(today, -1);

  let current = 0;
  if (anchor) {
    let cursor = anchor;
    while (set.has(cursor)) {
      current += 1;
      cursor = addDays(cursor, -1);
    }
  }

  return { current, longest, lastActiveDate };
}

export function streakFromEntries(entries: Entry[], today: string): Streak {
  return computeStreak(
    entries.map((e) => e.date),
    today,
  );
}
