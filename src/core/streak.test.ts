import assert from 'node:assert/strict';
import { test } from 'node:test';

import { computeStreak } from './streak';

const TODAY = '2024-03-10';

test('no activity → zero streak', () => {
  assert.deepEqual(computeStreak([], TODAY), { current: 0, longest: 0, lastActiveDate: null });
});

test('logged today only → current 1', () => {
  const s = computeStreak([TODAY], TODAY);
  assert.equal(s.current, 1);
  assert.equal(s.longest, 1);
  assert.equal(s.lastActiveDate, TODAY);
});

test('consecutive days up to today', () => {
  const s = computeStreak(['2024-03-08', '2024-03-09', '2024-03-10'], TODAY);
  assert.equal(s.current, 3);
  assert.equal(s.longest, 3);
});

test('today not logged but yesterday was → grace keeps current', () => {
  const s = computeStreak(['2024-03-08', '2024-03-09'], TODAY);
  assert.equal(s.current, 2, 'anchored at yesterday');
  assert.equal(s.lastActiveDate, '2024-03-09');
});

test('gap of 2+ days before today → current broken to 0, longest preserved', () => {
  const s = computeStreak(['2024-03-01', '2024-03-02', '2024-03-03'], TODAY);
  assert.equal(s.current, 0);
  assert.equal(s.longest, 3);
});

test('longest is the max run across history', () => {
  const dates = [
    '2024-02-01',
    '2024-02-02',
    '2024-02-03',
    '2024-02-04', // run of 4
    '2024-02-10',
    '2024-02-11', // run of 2
    '2024-03-09',
    '2024-03-10', // current run of 2
  ];
  const s = computeStreak(dates, TODAY);
  assert.equal(s.longest, 4);
  assert.equal(s.current, 2);
});

test('duplicate dates are deduped', () => {
  const s = computeStreak([TODAY, TODAY, '2024-03-09'], TODAY);
  assert.equal(s.current, 2);
});

test('crosses month boundary', () => {
  const s = computeStreak(['2024-02-29', '2024-03-01'], '2024-03-01');
  assert.equal(s.current, 2);
  assert.equal(s.longest, 2);
});
