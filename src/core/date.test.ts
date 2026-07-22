import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  addDays,
  dateKey,
  describeNow,
  diffDays,
  eachDay,
  isDateKey,
  startOfMonth,
  startOfWeek,
} from './date';

test('dateKey formats local Y-M-D zero-padded', () => {
  assert.equal(dateKey(new Date(2024, 0, 5)), '2024-01-05');
  assert.equal(dateKey(new Date(2024, 11, 31)), '2024-12-31');
});

test('isDateKey validates shape', () => {
  assert.ok(isDateKey('2024-01-05'));
  assert.ok(!isDateKey('2024-1-5'));
  assert.ok(!isDateKey('hello'));
});

test('describeNow: 固定 Date → 本地可读串(日期+周几+时分),确定性', () => {
  const d = new Date(2026, 6, 4, 15, 30); // 本地 2026-07-04 15:30
  const wd = ['日', '一', '二', '三', '四', '五', '六'][d.getDay()];
  assert.equal(describeNow(d), `2026-07-04(周${wd})15:30`);
  assert.equal(describeNow(d), describeNow(d)); // 同输入恒定
});

test('diffDays counts calendar days', () => {
  assert.equal(diffDays('2024-03-10', '2024-03-01'), 9);
  assert.equal(diffDays('2024-03-01', '2024-03-10'), -9);
  assert.equal(diffDays('2024-03-01', '2024-03-01'), 0);
});

test('addDays crosses months and leap days', () => {
  assert.equal(addDays('2024-12-31', 1), '2025-01-01');
  assert.equal(addDays('2024-02-28', 1), '2024-02-29'); // 2024 闰年
  assert.equal(addDays('2023-02-28', 1), '2023-03-01'); // 非闰年
  assert.equal(addDays('2024-03-01', -1), '2024-02-29');
});

test('startOfWeek returns Monday', () => {
  // 2024-03-10 是周日
  assert.equal(startOfWeek('2024-03-10'), '2024-03-04');
  // 2024-03-04 是周一
  assert.equal(startOfWeek('2024-03-04'), '2024-03-04');
});

test('startOfMonth', () => {
  assert.equal(startOfMonth('2024-03-10'), '2024-03-01');
});

test('eachDay inclusive range ascending', () => {
  assert.deepEqual(eachDay('2024-03-01', '2024-03-03'), [
    '2024-03-01',
    '2024-03-02',
    '2024-03-03',
  ]);
  assert.deepEqual(eachDay('2024-03-01', '2024-03-01'), ['2024-03-01']);
});
