import assert from 'node:assert/strict';
import { test } from 'node:test';

import { HeuristicAnalyzer } from './heuristic-analyzer';
import { buildDailyLogs } from './aggregate';
import { makeEntry } from './testkit';

const a = new HeuristicAnalyzer();
const DATE = '2024-03-10';

test('kind is heuristic', () => {
  assert.equal(a.kind, 'heuristic');
});

test('extracts multiple points and classifies them', async () => {
  const r = await a.analyzeEntry({ rawText: '今天跑步了,还读完了一本书', date: DATE });
  assert.equal(r.progressPoints.length, 2);
  const cats = r.progressPoints.map((p) => p.category);
  assert.ok(cats.includes('health'));
  assert.ok(cats.includes('learning'));
});

test('strong-signal clause gets higher magnitude', async () => {
  const r = await a.analyzeEntry({ rawText: '终于完成了拖了很久的项目报告', date: DATE });
  assert.ok(r.progressPoints[0].magnitude >= 2);
});

test('finds the smallest real progress even on a hard day', async () => {
  const r = await a.analyzeEntry({ rawText: '今天很难过,但没有崩溃,还是把饭做了', date: DATE });
  const cats = r.progressPoints.map((p) => p.category);
  assert.ok(cats.includes('mindset'));
});

test('empty text still yields a gentle point, never zero', async () => {
  const r = await a.analyzeEntry({ rawText: '', date: DATE });
  assert.equal(r.progressPoints.length, 1);
  assert.equal(r.progressPoints[0].category, 'mindset');
});

test('deterministic: same input + date → identical result', async () => {
  const r1 = await a.analyzeEntry({ rawText: '今天读了书', date: DATE });
  const r2 = await a.analyzeEntry({ rawText: '今天读了书', date: DATE });
  assert.deepEqual(r1, r2);
});

test('guided questions: returns 3, deterministic by date', async () => {
  const q1 = await a.generateGuidedQuestions({ date: DATE });
  const q2 = await a.generateGuidedQuestions({ date: DATE });
  assert.equal(q1.length, 3);
  assert.deepEqual(q1, q2);
});

test('compileGuided merges answers into an analysis', async () => {
  const r = await a.compileGuided({
    date: DATE,
    answers: [
      { question: '今天学到什么?', answer: '弄懂了一个算法' },
      { question: '身体如何?', answer: '散步了半小时' },
    ],
  });
  assert.ok(r.progressPoints.length >= 1);
});

test('review on empty period invites a first entry', async () => {
  const r = await a.generateReview({ period: 'week', rangeLabel: '3.4-3.10', logs: [] });
  assert.ok(r.narrative.includes('第一笔') || r.narrative.includes('还没有'));
  assert.deepEqual(r.highlights, []);
});

test('review with logs summarizes days and highlights', async () => {
  const logs = buildDailyLogs([
    makeEntry('2024-03-08', [{ text: '读完一本书', category: 'learning', magnitude: 3 }]),
    makeEntry('2024-03-09', [{ text: '跑了五公里', category: 'health', magnitude: 2 }]),
  ]);
  const r = await a.generateReview({ period: 'week', rangeLabel: '3.4-3.10', logs });
  assert.ok(r.narrative.includes('2 天'));
  assert.ok(r.highlights.length >= 1);
  assert.ok(r.highlights.includes('读完一本书'));
});
