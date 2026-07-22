import assert from 'node:assert/strict';
import { test } from 'node:test';

import { HeuristicAnalyzer } from './heuristic-analyzer';
import { reframeTag } from './positive-reframe';

test('reframeTag:问题词归到正向能力主题', () => {
  assert.equal(reframeTag('拖延'), '自律');
  assert.equal(reframeTag('焦虑'), '情绪');
  assert.equal(reframeTag('难过'), '情绪');
  assert.equal(reframeTag('内耗'), '情绪');
});

test('reframeTag:不认识的词原样返回(不做泛化)', () => {
  assert.equal(reframeTag('跑步'), '跑步');
  assert.equal(reframeTag('读书'), '读书');
  assert.equal(reframeTag(''), '');
  assert.equal(reframeTag(' 焦虑 '), '情绪'); // 容忍首尾空白
});

test('heuristic:负面情绪词不作为 tag(主题节点),但原文如实保留', async () => {
  const a = new HeuristicAnalyzer();
  const raw = '今天很焦虑,但还是撑过来了';
  const { progressPoints } = await a.analyzeEntry({ rawText: raw, date: '2026-07-03' });
  const tags = progressPoints.flatMap((p) => p.tags);

  // 约束 2:tag 里不出现问题词「焦虑」(不进 Wiki 当节点)
  assert.ok(!tags.includes('焦虑'), `tags 不该含「焦虑」:${tags.join(',') || '(空)'}`);
  // 已归到正向能力主题「情绪」
  assert.ok(tags.includes('情绪'), `tags 应含「情绪」:${tags.join(',') || '(空)'}`);
  // 约束 1:原文如实保留在进步点 text 里,未被美化/改写
  assert.ok(
    progressPoints.some((p) => p.text.includes('焦虑')),
    '进步点 text 应保留原文「焦虑」',
  );
});

test('heuristic:归一后 tag 去重(难过+焦虑 → 单个「情绪」)', async () => {
  const a = new HeuristicAnalyzer();
  const { progressPoints } = await a.analyzeEntry({
    rawText: '又难过又焦虑,但撑住了',
    date: '2026-07-03',
  });
  for (const p of progressPoints) {
    const seen = new Set(p.tags);
    assert.equal(seen.size, p.tags.length, `同一进步点 tags 不应重复:${p.tags.join(',')}`);
  }
});

test('heuristic:确定性——同输入两次结果一致', async () => {
  const a = new HeuristicAnalyzer();
  const input = { rawText: '今天很焦虑但撑过来了', date: '2026-07-03' };
  const r1 = await a.analyzeEntry(input);
  const r2 = await a.analyzeEntry(input);
  assert.deepEqual(r1, r2);
});
