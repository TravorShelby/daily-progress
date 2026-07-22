import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  coOccurrencesOf,
  describeConnection,
  edgePairKey,
  findEdgeInsight,
  staleInsight,
} from './insights';
import type { EdgeInsight } from './models';
import { makeEntry } from './testkit';
import { deriveThemes } from './themes';

const NOW = '2024-03-10T00:00:00.000Z';

test('edgePairKey:规范序,两个方向得到同一个键', () => {
  assert.equal(edgePairKey('t_b', 't_a'), edgePairKey('t_a', 't_b'));
  assert.equal(edgePairKey('t_a', 't_b'), 't_a|t_b');
});

test('findEdgeInsight:与传入顺序无关都能查中;查不中返回 null', () => {
  const list: EdgeInsight[] = [
    { aId: 't_a', bId: 't_b', text: 'x', basis: 2, source: 'ai', createdAt: NOW, updatedAt: NOW },
  ];
  assert.ok(findEdgeInsight(list, 't_a', 't_b'));
  assert.ok(findEdgeInsight(list, 't_b', 't_a')); // 反序也查得中
  assert.equal(findEdgeInsight(list, 't_a', 't_c'), null);
});

test('coOccurrencesOf:只取两主题同条记录内共现,别名匹配,倒序', () => {
  const entries = [
    makeEntry('2024-03-01', [
      { text: '晨跑5公里', category: 'health', tags: ['晨跑'] },
      { text: '读完一章', category: 'learning', tags: ['看书'] },
    ]),
    makeEntry('2024-03-05', [
      { text: '夜跑', category: 'health', tags: ['夜跑'] },
      { text: '读书半小时', category: 'learning', tags: ['阅读'] },
    ]),
    // 只有跑步、没有读书 → 不算共现
    makeEntry('2024-03-03', [{ text: '慢跑', category: 'health', tags: ['慢跑'] }]),
  ];
  const themes = deriveThemes(entries, NOW);
  const run = themes.find((t) => t.canonicalName === '跑步')!;
  const read = themes.find((t) => t.canonicalName === '读书')!;
  const occ = coOccurrencesOf(entries, run, read);
  assert.equal(occ.length, 2); // 3-01 与 3-05,3-03 不计
  assert.equal(occ[0].date, '2024-03-05'); // 最近在前
  assert.equal(occ[1].date, '2024-03-01');
  assert.ok(occ[0].aText.length > 0 && occ[0].bText.length > 0);
});

test('coOccurrencesOf:同一进步点同时带 A、B 两 tag → 不计共现(需两个不同的点)', () => {
  const entries = [
    // 单个进步点同时带 晨跑 + 看书 → 不算共现(与 graph 边口径不同,这里更严)
    makeEntry('2024-03-01', [{ text: '跑步时听书', category: 'health', tags: ['晨跑', '看书'] }]),
    // 两个不同的点分别带 → 才算一次共现
    makeEntry('2024-03-02', [
      { text: '晨跑', category: 'health', tags: ['夜跑'] },
      { text: '看书', category: 'learning', tags: ['阅读'] },
    ]),
  ];
  const themes = deriveThemes(entries, NOW);
  const run = themes.find((t) => t.canonicalName === '跑步')!;
  const read = themes.find((t) => t.canonicalName === '读书')!;
  const occ = coOccurrencesOf(entries, run, read);
  assert.equal(occ.length, 1); // 只有 03-02 计入
  assert.equal(occ[0].date, '2024-03-02');
});

test('staleInsight + coOccurrencesOf:basis 用完整长度,新增共现 ≥3 才过时', () => {
  const insight: EdgeInsight = {
    aId: 't_a', bId: 't_b', text: 'x', basis: 2, source: 'ai', createdAt: NOW, updatedAt: NOW,
  };
  // 当前共现 4 次 → +2,未过时
  assert.equal(staleInsight(insight, 4), false);
  // 当前共现 5 次 → +3,过时
  assert.equal(staleInsight(insight, 5), true);
});

test('describeConnection:有证据引用天数/主题名;空证据也有兜底句', () => {
  const occ = [
    { date: '2024-03-05', aText: '夜跑', bText: '读书半小时' },
    { date: '2024-03-01', aText: '晨跑5公里', bText: '读完一章' },
  ];
  const s = describeConnection('跑步', '读书', occ);
  assert.match(s, /「跑步」/);
  assert.match(s, /「读书」/);
  assert.match(s, /2 天|2 次/);

  const empty = describeConnection('跑步', '读书', []);
  assert.ok(empty.length > 0);
  assert.match(empty, /「跑步」/);
});

test('staleInsight:共现明显增长(≥3)才算过时', () => {
  const ins: EdgeInsight = {
    aId: 't_a', bId: 't_b', text: 'x', basis: 2, source: 'ai', createdAt: NOW, updatedAt: NOW,
  };
  assert.equal(staleInsight(ins, 4), false); // +2,未到阈值
  assert.equal(staleInsight(ins, 5), true); // +3,过时
});
