import assert from 'node:assert/strict';
import { test } from 'node:test';
import { queryProgressSummary } from './coach-query';
import { makeEntry } from './testkit';

const TODAY = '2026-07-04'; // 周六
// 本周一 = 2026-06-29;上月内 = 2026-06-20;今天 = 2026-07-04
const entries = [
  makeEntry('2026-06-20', [{ text: '六月读了本书', tags: ['读书'] }]), // 本月前、非本周
  makeEntry('2026-06-30', [{ text: '周二晨跑', tags: ['晨跑'] }]), // 本周内
  makeEntry('2026-07-04', [{ text: '今天撸铁', tags: ['撸铁'] }]), // 今天
  makeEntry('2026-07-05', [{ text: '未来的记录', tags: ['跑步'] }]), // 未来,应排除
];

test('period=today 只取今天,排除未来', () => {
  const s = queryProgressSummary(entries, { period: 'today' }, TODAY);
  assert.match(s, /今天共 1 条/);
  assert.match(s, /今天撸铁/);
  assert.doesNotMatch(s, /未来的记录/);
});

test('period=week 取本周一至今天(含 06-30、07-04,不含 06-20)', () => {
  const s = queryProgressSummary(entries, { period: 'week' }, TODAY);
  assert.match(s, /本周共 2 条/);
  assert.match(s, /晨跑/);
  assert.doesNotMatch(s, /六月读了本书/);
});

test('period=month 取本月(07-04,不含 6 月)', () => {
  const s = queryProgressSummary(entries, { period: 'month' }, TODAY);
  assert.match(s, /本月共 1 条/);
});

test('无 period → 不限时间(不含未来),共 3 条', () => {
  const s = queryProgressSummary(entries, {}, TODAY);
  assert.match(s, /目前共 3 条/);
});

test('theme 用同义词表归一:查「健身」命中 tag「撸铁」', () => {
  // 撸铁 → 健身(theme-aliases),健身 → 健身;canonical 相同即命中
  const s = queryProgressSummary(entries, { period: 'today', theme: '健身' }, TODAY);
  assert.match(s, /关于「健身」共 1 条/);
  assert.match(s, /今天撸铁/);
});

test('theme 无命中 → 友好空结果', () => {
  const s = queryProgressSummary(entries, { period: 'today', theme: '游泳' }, TODAY);
  assert.match(s, /关于「游泳」还没有相关记录/);
});

test('空 entries → 空结果', () => {
  assert.match(queryProgressSummary([], { period: 'week' }, TODAY), /本周还没有相关记录/);
});
