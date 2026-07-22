/** 测试/CLI 辅助:构造 Entry/ProgressPoint。非 *.test.ts,不会被当作测试运行。 */
import { type Entry, type Mood, type ProgressPoint, newId } from './models';
import { scorePoints } from './scoring';

export function makePoint(p: Partial<ProgressPoint> = {}): ProgressPoint {
  return {
    id: p.id ?? newId('p'),
    text: p.text ?? '一个进步',
    category: p.category ?? 'life',
    magnitude: p.magnitude ?? 1,
    tags: p.tags ?? [],
  };
}

export function makeEntry(
  date: string,
  points: Partial<ProgressPoint>[] = [{}],
  extra: { id?: string; createdAt?: string; rawText?: string; mood?: Mood } = {},
): Entry {
  const progressPoints = points.map(makePoint);
  const createdAt = extra.createdAt ?? `${date}T12:00:00.000Z`;
  return {
    id: extra.id ?? newId('e'),
    date,
    createdAt,
    updatedAt: createdAt,
    rawText: extra.rawText ?? '今天的记录',
    source: 'freeText',
    mood: extra.mood,
    progressPoints,
    analysis: {
      summary: '小结',
      encouragement: '加油',
      score: scorePoints(progressPoints),
    },
    analyzedBy: 'heuristic',
  };
}
