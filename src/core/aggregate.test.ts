import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildDailyLog, buildDailyLogs, categoryTotals, groupByDate } from './aggregate';
import { scorePoints } from './scoring';
import { makeEntry } from './testkit';

test('groupByDate buckets entries by day', () => {
  const entries = [
    makeEntry('2024-03-01'),
    makeEntry('2024-03-01'),
    makeEntry('2024-03-02'),
  ];
  const g = groupByDate(entries);
  assert.equal(g.get('2024-03-01')!.length, 2);
  assert.equal(g.get('2024-03-02')!.length, 1);
});

test('buildDailyLog scores the merged points of the day, not per-entry sum', () => {
  // 两条记录、各一个 mag2 点;合并后应等于「一天两个 mag2 点」的分数
  const e1 = makeEntry('2024-03-01', [{ magnitude: 2, category: 'work' }]);
  const e2 = makeEntry('2024-03-01', [{ magnitude: 2, category: 'health' }]);
  const log = buildDailyLog('2024-03-01', [e1, e2]);
  assert.equal(log.pointCount, 2);
  assert.equal(
    log.score,
    scorePoints([
      { magnitude: 2, category: 'work' },
      { magnitude: 2, category: 'health' },
    ]),
  );
  assert.equal(log.categoryCounts.work, 1);
  assert.equal(log.categoryCounts.health, 1);
  assert.equal(log.categoryCounts.learning, 0);
});

test('buildDailyLogs sorted ascending by date', () => {
  const logs = buildDailyLogs([
    makeEntry('2024-03-03'),
    makeEntry('2024-03-01'),
    makeEntry('2024-03-02'),
  ]);
  assert.deepEqual(
    logs.map((l) => l.date),
    ['2024-03-01', '2024-03-02', '2024-03-03'],
  );
});

test('categoryTotals counts across all entries', () => {
  const totals = categoryTotals([
    makeEntry('2024-03-01', [
      { category: 'learning' },
      { category: 'learning' },
      { category: 'health' },
    ]),
  ]);
  assert.equal(totals.learning, 2);
  assert.equal(totals.health, 1);
  assert.equal(totals.work, 0);
});
