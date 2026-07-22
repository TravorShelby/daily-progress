import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { CategoryKey, Magnitude } from './models';
import { scoreBand, scorePoints } from './scoring';

const p = (magnitude: Magnitude, category: CategoryKey) => ({ magnitude, category });

test('empty day scores 0', () => {
  assert.equal(scorePoints([]), 0);
});

test('single point gives immediate positive feedback, scaled by magnitude', () => {
  const s1 = scorePoints([p(1, 'learning')]);
  const s2 = scorePoints([p(2, 'learning')]);
  const s3 = scorePoints([p(3, 'learning')]);
  assert.ok(s1 >= 30 && s1 <= 35, `mag1 → ${s1}`);
  assert.ok(s2 >= 44 && s2 <= 49, `mag2 → ${s2}`);
  assert.ok(s3 >= 55 && s3 <= 60, `mag3 → ${s3}`);
  assert.ok(s1 < s2 && s2 < s3);
});

test('variety (distinct categories) is rewarded', () => {
  const sameCat = scorePoints([p(1, 'learning'), p(1, 'learning')]);
  const twoCats = scorePoints([p(1, 'learning'), p(1, 'health')]);
  assert.ok(twoCats > sameCat, `${twoCats} > ${sameCat}`);
});

test('a balanced few-point day lands in the great band (~82)', () => {
  const s = scorePoints([p(2, 'learning'), p(2, 'learning'), p(2, 'health')]);
  assert.ok(s >= 78 && s <= 85, `→ ${s}`);
});

test('a rich day saturates high but stays <= 100', () => {
  const many = [
    p(3, 'learning'),
    p(2, 'health'),
    p(2, 'work'),
    p(3, 'mindset'),
    p(2, 'habit'),
  ];
  const s = scorePoints(many);
  assert.ok(s >= 94 && s <= 100, `→ ${s}`);
});

test('marginal returns diminish', () => {
  const one = scorePoints([p(2, 'work')]);
  const two = scorePoints([p(2, 'work'), p(2, 'health')]);
  const three = scorePoints([p(2, 'work'), p(2, 'health'), p(2, 'learning')]);
  assert.ok(two - one > three - two, 'each added point adds less');
});

test('scoreBand thresholds', () => {
  assert.equal(scoreBand(10), 'spark');
  assert.equal(scoreBand(50), 'good');
  assert.equal(scoreBand(70), 'great');
  assert.equal(scoreBand(90), 'shine');
});
