/**
 * 进步分(确定性、可解释)。两种分析器共用,保证一致。
 * 公式与标定见 docs/02-data-model.md#算法。
 */
import type { CategoryKey, Magnitude } from './models';

const K = 4.2;

type ScorablePoint = { magnitude: Magnitude | number; category: CategoryKey };

/**
 * raw = Σ magnitude + 0.6 * 不同类别数;score = round(100 * (1 - e^(-raw/K)))。
 * 首点即给明显正反馈,之后边际递减,并奖励多样性。
 */
export function scorePoints(points: ScorablePoint[]): number {
  if (points.length === 0) return 0;
  const totalMagnitude = points.reduce((sum, p) => sum + p.magnitude, 0);
  const distinct = new Set(points.map((p) => p.category)).size;
  const raw = totalMagnitude + 0.6 * distinct;
  return Math.round(100 * (1 - Math.exp(-raw / K)));
}

/** 给一组进步点打分(便捷封装)。 */
export function scoreFromPoints(
  points: { magnitude: Magnitude; category: CategoryKey }[],
): number {
  return scorePoints(points);
}

/** 0-100 分 → 鼓励语区间标签,UI/兜底鼓励语据此选词。 */
export type ScoreBand = 'spark' | 'good' | 'great' | 'shine';

export function scoreBand(score: number): ScoreBand {
  if (score >= 85) return 'shine';
  if (score >= 65) return 'great';
  if (score >= 40) return 'good';
  return 'spark';
}
