import assert from 'node:assert/strict';
import { test } from 'node:test';

import type {
  AnalyzeInput,
  AnalyzeResult,
  ChatInput,
  ConnectionInput,
  ConnectionResult,
  GuidedCompileInput,
  GuidedContext,
  ProgressAnalyzer,
  ReviewInput,
  ReviewResult,
  ThemeMergeInput,
  ThemeMergeResult,
} from './analyzer';
import { assembleThemeMerge } from './analyzer-shared';
import { AnalyzerService, buildEntry } from './analyzer-service';
import { HeuristicAnalyzer } from './heuristic-analyzer';

class FakeClaude implements ProgressAnalyzer {
  readonly kind = 'claude' as const;
  constructor(private readonly fail = false) {}
  async analyzeEntry(_i: AnalyzeInput): Promise<AnalyzeResult> {
    if (this.fail) throw new Error('boom');
    return {
      progressPoints: [{ text: 'AI 提炼的进步', category: 'work', magnitude: 2, tags: [] }],
      summary: 'AI 小结',
      encouragement: 'AI 鼓励',
    };
  }
  async generateGuidedQuestions(_c: GuidedContext) {
    if (this.fail) throw new Error('boom');
    return ['AI 问题1', 'AI 问题2', 'AI 问题3'];
  }
  async compileGuided(_i: GuidedCompileInput): Promise<AnalyzeResult> {
    if (this.fail) throw new Error('boom');
    return { progressPoints: [{ text: 'x', category: 'life', magnitude: 1, tags: [] }], summary: 's', encouragement: 'e' };
  }
  async generateReview(_i: ReviewInput): Promise<ReviewResult> {
    if (this.fail) throw new Error('boom');
    return { title: 't', narrative: 'n', highlights: [], suggestion: 's' };
  }
  async chat(_i: ChatInput): Promise<string> {
    if (this.fail) throw new Error('boom');
    return 'AI 回复';
  }
  async refineThemes(input: ThemeMergeInput): Promise<ThemeMergeResult> {
    if (this.fail) throw new Error('boom');
    const themeId = input.existingThemes[0]?.id;
    return { merges: themeId ? input.newTags.map((tag) => ({ tag, themeId })) : [] };
  }
  async explainConnection(input: ConnectionInput): Promise<ConnectionResult> {
    if (this.fail) throw new Error('boom');
    return { text: `AI解读:${input.themeA}×${input.themeB}(${input.evidence.length}条证据)` };
  }
}

const heuristic = new HeuristicAnalyzer();

test('usingAI reflects presence of primary', () => {
  assert.equal(new AnalyzerService(new FakeClaude(), heuristic).usingAI, true);
  assert.equal(new AnalyzerService(null, heuristic).usingAI, false);
});

test('primary success → analyzedBy claude', async () => {
  const svc = new AnalyzerService(new FakeClaude(false), heuristic);
  const { result, analyzedBy } = await svc.analyze({ rawText: '随便', date: '2024-03-10' });
  assert.equal(analyzedBy, 'claude');
  assert.equal(result.summary, 'AI 小结');
});

test('primary failure → transparently falls back to heuristic', async () => {
  const svc = new AnalyzerService(new FakeClaude(true), heuristic);
  const { result, analyzedBy } = await svc.analyze({ rawText: '今天跑步了', date: '2024-03-10' });
  assert.equal(analyzedBy, 'heuristic');
  assert.ok(result.progressPoints.length >= 1);
});

test('no primary → heuristic', async () => {
  const svc = new AnalyzerService(null, heuristic);
  const { analyzedBy } = await svc.analyze({ rawText: '今天读书', date: '2024-03-10' });
  assert.equal(analyzedBy, 'heuristic');
});

test('chat: primary success returns reply; primary failure rejects (UI surfaces it)', async () => {
  const ok = new AnalyzerService(new FakeClaude(false), heuristic);
  assert.equal(await ok.chat({ messages: [{ role: 'user', content: '嗨' }] }), 'AI 回复');

  // 配了 AI 但调用失败 → 抛错(不静默退回本地的误导性回复)
  const bad = new AnalyzerService(new FakeClaude(true), heuristic);
  await assert.rejects(() => bad.chat({ messages: [{ role: 'user', content: '嗨' }] }));

  // 没配 AI(无 primary)→ 本地诚实回应
  const local = new AnalyzerService(null, heuristic);
  const reply = await local.chat({
    messages: [{ role: 'user', content: '嗨' }],
    context: { streakCurrent: 3 },
  });
  assert.match(reply, /本地模式/);
  assert.match(reply, /连续记录 3 天/);
});

test('refineThemes: primary 成功返回归并建议', async () => {
  const svc = new AnalyzerService(new FakeClaude(false), heuristic);
  const r = await svc.refineThemes({
    newTags: ['夜跑步'],
    existingThemes: [{ id: 't1', canonicalName: '跑步' }],
  });
  assert.deepEqual(r.merges, [{ tag: '夜跑步', themeId: 't1' }]);
});

test('refineThemes: primary 失败回退 heuristic(空建议,不抛错)', async () => {
  const svc = new AnalyzerService(new FakeClaude(true), heuristic);
  const r = await svc.refineThemes({
    newTags: ['夜跑步'],
    existingThemes: [{ id: 't1', canonicalName: '跑步' }],
  });
  assert.deepEqual(r.merges, []);
});

test('refineThemes: 无新词时不调用 AI', async () => {
  let called = false;
  class Spy extends FakeClaude {
    async refineThemes(i: ThemeMergeInput): Promise<ThemeMergeResult> {
      called = true;
      return super.refineThemes(i);
    }
  }
  const svc = new AnalyzerService(new Spy(), heuristic);
  const r = await svc.refineThemes({ newTags: [], existingThemes: [{ id: 't1', canonicalName: '跑步' }] });
  assert.deepEqual(r.merges, []);
  assert.equal(called, false); // 守卫提前返回,未触发 AI
});

test('heuristic.refineThemes 离线返回空建议(不强行归并)', async () => {
  const r = await heuristic.refineThemes({
    newTags: ['夜跑步'],
    existingThemes: [{ id: 't1', canonicalName: '跑步' }],
  });
  assert.deepEqual(r.merges, []);
});

const EV = [{ date: '2024-03-01', aText: '晨跑5公里', bText: '读完一章' }];

test('explainConnection: primary 成功返回 AI 解读', async () => {
  const svc = new AnalyzerService(new FakeClaude(false), heuristic);
  const r = await svc.explainConnection({ themeA: '跑步', themeB: '读书', evidence: EV });
  assert.match(r.text, /AI解读:跑步×读书/);
});

test('explainConnection: primary 失败回退 heuristic 的确定性解读(有话说)', async () => {
  const svc = new AnalyzerService(new FakeClaude(true), heuristic);
  const r = await svc.explainConnection({ themeA: '跑步', themeB: '读书', evidence: EV });
  assert.match(r.text, /「跑步」和「读书」|「跑步」|「读书」/);
  assert.ok(r.text.length > 0);
});

test('explainConnection: 无证据时不调 AI,直接走确定性兜底', async () => {
  let called = false;
  class Spy extends FakeClaude {
    async explainConnection(i: ConnectionInput): Promise<ConnectionResult> {
      called = true;
      return super.explainConnection(i);
    }
  }
  const svc = new AnalyzerService(new Spy(), heuristic);
  const r = await svc.explainConnection({ themeA: '跑步', themeB: '读书', evidence: [] });
  assert.equal(called, false); // 守卫提前返回,未触发 AI
  assert.ok(r.text.length > 0); // 兜底仍有话说
});

test('heuristic.explainConnection 离线给确定性解读(基于证据)', async () => {
  const withEv = await heuristic.explainConnection({ themeA: '跑步', themeB: '读书', evidence: EV });
  assert.match(withEv.text, /「跑步」/);
  assert.match(withEv.text, /「读书」/);
  const noEv = await heuristic.explainConnection({ themeA: '跑步', themeB: '读书', evidence: [] });
  assert.ok(noEv.text.length > 0); // 空证据也不留白
});

test('assembleThemeMerge: 剔除非法 themeId/未知 tag/重复,空建议不抛错', () => {
  const validTags = new Set(['夜跑步', '看书']);
  const validIds = new Set(['t1']);
  const r = assembleThemeMerge(
    {
      merges: [
        { tag: '夜跑步', themeId: 't1' }, // 合法
        { tag: '夜跑步', themeId: 't1' }, // 重复 → 丢
        { tag: '未知词', themeId: 't1' }, // tag 不在新词 → 丢
        { tag: '看书', themeId: 'tX' }, // themeId 不存在 → 丢
      ],
    },
    validTags,
    validIds,
  );
  assert.deepEqual(r.merges, [{ tag: '夜跑步', themeId: 't1' }]);
  assert.deepEqual(assembleThemeMerge({}, validTags, validIds).merges, []); // 缺字段不抛错
});

test('buildEntry assigns ids and computes deterministic score', () => {
  const entry = buildEntry({
    rawText: '今天的记录',
    analyzedBy: 'heuristic',
    date: '2024-03-10',
    now: '2024-03-10T12:00:00.000Z',
    result: {
      progressPoints: [
        { text: 'a', category: 'work', magnitude: 2, tags: [] },
        { text: 'b', category: 'health', magnitude: 1, tags: [] },
      ],
      summary: 's',
      encouragement: 'e',
    },
  });
  assert.equal(entry.progressPoints.length, 2);
  assert.ok(entry.progressPoints.every((p) => p.id.length > 0));
  assert.ok(entry.analysis.score > 0);
  assert.equal(entry.date, '2024-03-10');
  assert.equal(entry.analyzedBy, 'heuristic');
});
