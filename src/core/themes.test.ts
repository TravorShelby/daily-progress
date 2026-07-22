import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Theme } from './models';
import { makeEntry } from './testkit';
import {
  buildTagIndex,
  canonicalizeTag,
  deriveThemes,
  findUnthemedTags,
  progressForTheme,
  resolveTheme,
  summarizeThemeChange,
  syncThemes,
  themesForEntry,
} from './themes';

const NOW = '2024-03-10T00:00:00.000Z';

test('canonicalizeTag:同义词归一,未知词返回自身,畸形返回空串', () => {
  assert.equal(canonicalizeTag('晨跑'), '跑步');
  assert.equal(canonicalizeTag('夜跑'), '跑步');
  assert.equal(canonicalizeTag('看书'), '读书');
  assert.equal(canonicalizeTag('遛狗'), '遛狗'); // 没进表 → 自身
  assert.equal(canonicalizeTag('   '), '');
});

test('deriveThemes:把同义词变体合并成单个主题,统计正确', () => {
  const entries = [
    makeEntry('2024-03-01', [{ tags: ['晨跑'], category: 'health' }]),
    makeEntry('2024-03-02', [{ tags: ['夜跑'], category: 'health' }]),
    makeEntry('2024-03-03', [{ tags: ['慢跑', '跑步'], category: 'health' }]),
  ];
  const themes = deriveThemes(entries, NOW);
  assert.equal(themes.length, 1);
  const run = themes[0];
  assert.equal(run.canonicalName, '跑步');
  assert.equal(run.count, 4); // 晨跑+夜跑+慢跑+跑步 各 1 次
  assert.equal(run.days, 3);
  assert.equal(run.category, 'health');
  assert.deepEqual(run.aliases, ['夜跑', '慢跑', '晨跑', '跑步'].sort());
  assert.equal(run.firstDate, '2024-03-01');
  assert.equal(run.lastDate, '2024-03-03');
});

test('deriveThemes:确定性 —— 相同输入两次结果完全相等', () => {
  const entries = [
    makeEntry('2024-03-01', [
      { tags: ['晨跑'], category: 'health' },
      { tags: ['看书'], category: 'learning' },
    ]),
    makeEntry('2024-03-02', [{ tags: ['阅读', '坚持'], category: 'learning' }]),
  ];
  const a = deriveThemes(entries, NOW);
  const b = deriveThemes(entries, NOW);
  assert.deepEqual(a, b);
});

test('deriveThemes:多数票决定主题类别', () => {
  const entries = [
    makeEntry('2024-03-01', [{ tags: ['复盘'], category: 'work' }]),
    makeEntry('2024-03-02', [{ tags: ['总结'], category: 'work' }]),
    makeEntry('2024-03-03', [{ tags: ['回顾'], category: 'learning' }]),
  ];
  const themes = deriveThemes(entries, NOW);
  const fupan = themes.find((t) => t.canonicalName === '复盘');
  assert.ok(fupan);
  assert.equal(fupan?.category, 'work'); // 复盘/总结(work) 2 : 回顾(learning) 1
});

test('syncThemes:重算保留已有主题的稳定 id 与 createdAt', () => {
  const e1 = [makeEntry('2024-03-01', [{ tags: ['晨跑'], category: 'health' }])];
  const first = deriveThemes(e1, NOW);
  const id0 = first[0].id;

  const e2 = [...e1, makeEntry('2024-03-05', [{ tags: ['夜跑'], category: 'health' }])];
  const second = syncThemes(e2, first, '2024-03-06T00:00:00.000Z');
  assert.equal(second.length, 1);
  assert.equal(second[0].id, id0); // id 不变
  assert.equal(second[0].createdAt, NOW); // createdAt 保留
  assert.equal(second[0].updatedAt, '2024-03-06T00:00:00.000Z'); // updatedAt 刷新
  assert.equal(second[0].count, 2);
});

test('syncThemes:保留已有主题(含 AI 归并)的别名路由,新词不另立主题', () => {
  const existing: Theme[] = [
    {
      id: 't_fixed',
      canonicalName: '洗漱',
      aliases: ['洗漱', '刷牙'], // 刷牙 是 AI 补进来的(不在静态表)
      category: 'habit',
      count: 0,
      days: 0,
      firstDate: '',
      lastDate: '',
      source: 'ai',
      createdAt: NOW,
      updatedAt: NOW,
    },
  ];
  const entries = [makeEntry('2024-03-02', [{ tags: ['刷牙'], category: 'habit' }])];
  const themes = syncThemes(entries, existing, NOW);
  assert.equal(themes.length, 1); // 刷牙 归进洗漱,不新建
  assert.equal(themes[0].id, 't_fixed');
  assert.equal(themes[0].canonicalName, '洗漱');
});

test('buildTagIndex + resolveTheme:原始标签能查回主题', () => {
  const entries = [makeEntry('2024-03-01', [{ tags: ['晨跑'], category: 'health' }])];
  const themes = deriveThemes(entries, NOW);
  const idx = buildTagIndex(themes);
  const t = resolveTheme('晨跑', idx, themes);
  assert.ok(t);
  assert.equal(t?.canonicalName, '跑步');
  assert.equal(resolveTheme('从没出现过', idx, themes), null);
});

test('findUnthemedTags:只返回没进静态表、且仍自成主题的新词', () => {
  const entries = [
    makeEntry('2024-03-01', [
      { tags: ['跑步'], category: 'health' }, // 静态表已知 → 排除
      { tags: ['遛狗'], category: 'life' }, // 新词,自成主题 → 返回
    ]),
  ];
  const themes = deriveThemes(entries, NOW);
  assert.deepEqual(findUnthemedTags(entries, themes), ['遛狗']);

  // 若 遛狗 已被(AI)折叠进「散步」,则不再返回
  const walkTheme: Theme = {
    id: 't_walk',
    canonicalName: '散步',
    aliases: ['散步', '遛狗'],
    category: 'health',
    count: 0,
    days: 0,
    firstDate: '',
    lastDate: '',
    source: 'ai',
    createdAt: NOW,
    updatedAt: NOW,
  };
  assert.deepEqual(findUnthemedTags(entries, [walkTheme]), []);
});

test('progressForTheme:按 aliases 匹配相关进步点,最近在前', () => {
  const entries = [
    makeEntry('2024-03-01', [{ text: '晨跑', category: 'health', tags: ['晨跑'] }]),
    makeEntry('2024-03-05', [{ text: '夜跑', category: 'health', tags: ['夜跑'] }]),
    makeEntry('2024-03-03', [{ text: '看书', category: 'learning', tags: ['看书'] }]),
  ];
  const themes = deriveThemes(entries, NOW);
  const run = themes.find((t) => t.canonicalName === '跑步') as Theme;
  const rel = progressForTheme(entries, run);
  assert.equal(rel.length, 2); // 晨跑 + 夜跑,不含看书
  assert.equal(rel[0].date, '2024-03-05'); // 最近在前
  assert.equal(rel[1].date, '2024-03-01');
});

test('summarizeThemeChange:count=0 兜底;有记录讲统计+趋势;确定性', () => {
  const empty: Theme = {
    id: 't0', canonicalName: '冥想', aliases: ['冥想'], category: 'mindset',
    count: 0, days: 0, firstDate: '', lastDate: '', source: 'alias', createdAt: NOW, updatedAt: NOW,
  };
  assert.match(summarizeThemeChange(empty, '2024-03-10'), /还在等你的第一次/);

  const t: Theme = {
    id: 't1', canonicalName: '跑步', aliases: ['跑步', '晨跑'], category: 'health',
    count: 8, days: 6, firstDate: '2024-03-01', lastDate: '2024-03-09', source: 'alias',
    createdAt: NOW, updatedAt: NOW,
  };
  const s = summarizeThemeChange(t, '2024-03-10'); // gap 1 天 → 还在继续
  assert.match(s, /记录了 8 次/);
  assert.match(s, /坚持了 6 天/);
  assert.match(s, /还在继续/);
  assert.equal(summarizeThemeChange(t, '2024-03-10'), s); // 确定性
  assert.match(summarizeThemeChange(t, '2024-05-10'), /没出现|拾起/); // gap 大 → 沉寂
});

test('themesForEntry:tag 归到主题、去重、按序、忽略未知词', () => {
  const entries = [
    makeEntry('2024-03-01', [{ tags: ['晨跑'], category: 'health' }]),
    makeEntry('2024-03-02', [{ tags: ['看书'], category: 'learning' }]),
  ];
  const themes = deriveThemes(entries, NOW); // 跑步 / 读书
  const entry = makeEntry('2024-03-03', [
    { text: '又跑步了', category: 'health', tags: ['夜跑'] }, // → 跑步
    { text: '读了会儿', category: 'learning', tags: ['阅读'] }, // → 读书
    { text: '还是跑步', category: 'health', tags: ['慢跑'] }, // → 跑步(去重)
    { text: '陌生', category: 'life', tags: ['遛狗'] }, // 未知 → 忽略
  ]);
  const touched = themesForEntry(entry, themes);
  assert.deepEqual(
    touched.map((t) => t.canonicalName),
    ['跑步', '读书'], // 去重 + 首次出现顺序
  );
});

test('themesForEntry:容忍畸形/空 tags,不抛错', () => {
  const themes = deriveThemes([makeEntry('2024-03-01', [{ tags: ['晨跑'], category: 'health' }])], NOW);
  // @ts-expect-error 故意传畸形 tags
  const entry = makeEntry('2024-03-02', [{ tags: [null, 42, '晨跑', ''] }]);
  const touched = themesForEntry(entry, themes);
  assert.equal(touched.length, 1);
  assert.equal(touched[0].canonicalName, '跑步');
});

test('syncThemes:容忍缺失/畸形 tags,不抛错', () => {
  const entries = [
    makeEntry('2024-03-01', [{ tags: ['', '   ', '晨跑'], category: 'health' }]),
    // @ts-expect-error 故意传畸形 tags 测试防御性
    makeEntry('2024-03-02', [{ tags: [null, 42, '夜跑'], category: 'health' }]),
  ];
  const themes = syncThemes(entries, [], NOW);
  assert.equal(themes.length, 1);
  assert.equal(themes[0].canonicalName, '跑步');
  assert.equal(themes[0].count, 2); // 只有 晨跑、夜跑 有效
});
