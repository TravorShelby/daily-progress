import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  buildGraph,
  graphStats,
  growthDelta,
  networkInsights,
  pruneGraph,
  resolverFromThemes,
  type TagResolver,
} from './graph';
import { makeEntry } from './testkit';
import { buildTagIndex, deriveThemes } from './themes';

/** 从 entries 派生真实主题,构造一个 resolver 供测试。 */
function themeResolver(entries: ReturnType<typeof makeEntry>[]): TagResolver {
  const themes = deriveThemes(entries, '2024-03-10T00:00:00.000Z');
  const idx = buildTagIndex(themes);
  const byId = new Map(themes.map((t) => [t.id, t]));
  return {
    toThemeId: (tag) => idx.get(tag) ?? tag,
    label: (id) => byId.get(id)?.canonicalName ?? id,
    aliases: (id) => byId.get(id)?.aliases ?? [],
  };
}

test('buildGraph 把标签变成节点,权重 = 出现次数', () => {
  const entries = [
    makeEntry('2024-03-01', [{ tags: ['阅读'], category: 'learning' }]),
    makeEntry('2024-03-02', [{ tags: ['阅读'], category: 'learning' }]),
    makeEntry('2024-03-03', [{ tags: ['跑步'], category: 'health' }]),
  ];
  const g = buildGraph(entries);
  const reading = g.nodes.find((n) => n.id === '阅读')!;
  assert.equal(reading.weight, 2);
  assert.equal(reading.days, 2);
  assert.equal(reading.category, 'learning');
  assert.equal(g.nodes.length, 2);
});

test('buildGraph 同一条记录内的不同标签共现连边', () => {
  const entries = [
    makeEntry('2024-03-01', [
      { tags: ['英语'], category: 'learning' },
      { tags: ['坚持'], category: 'habit' },
    ]),
    // 第二天再次共现 → 边权重累加到 2
    makeEntry('2024-03-02', [{ tags: ['英语', '坚持'], category: 'learning' }]),
  ];
  const g = buildGraph(entries);
  assert.equal(g.edges.length, 1);
  const edge = g.edges[0];
  assert.deepEqual([edge.source, edge.target].sort(), ['坚持', '英语']);
  assert.equal(edge.weight, 2);
});

test('buildGraph 不在不同记录之间连边(只在同条记录内共现)', () => {
  const entries = [
    makeEntry('2024-03-01', [{ tags: ['阅读'] }]),
    makeEntry('2024-03-02', [{ tags: ['跑步'] }]),
  ];
  const g = buildGraph(entries);
  assert.equal(g.edges.length, 0);
});

test('buildGraph 多数票决定节点类别', () => {
  const entries = [
    makeEntry('2024-03-01', [{ tags: ['复盘'], category: 'work' }]),
    makeEntry('2024-03-02', [{ tags: ['复盘'], category: 'work' }]),
    makeEntry('2024-03-03', [{ tags: ['复盘'], category: 'learning' }]),
  ];
  const g = buildGraph(entries);
  assert.equal(g.nodes.find((n) => n.id === '复盘')!.category, 'work');
});

test('buildGraph 容忍缺失/畸形数据,不抛错', () => {
  const entries = [
    makeEntry('2024-03-01', [{ tags: ['', '   ', '正常'] }]),
    // @ts-expect-error 故意传畸形 tags 测试防御性
    makeEntry('2024-03-02', [{ tags: [null, 42, '正常'] }]),
  ];
  const g = buildGraph(entries);
  const normal = g.nodes.find((n) => n.id === '正常')!;
  assert.equal(normal.weight, 2);
  assert.equal(g.nodes.length, 1); // 空白/畸形标签被丢弃
});

test('pruneGraph 只保留权重最高的 N 个节点及其内部边', () => {
  const entries = [
    makeEntry('2024-03-01', [
      { tags: ['A'] },
      { tags: ['A'] },
      { tags: ['A'] },
      { tags: ['B'] },
      { tags: ['B'] },
      { tags: ['C'] },
    ]),
  ];
  const full = buildGraph(entries);
  const pruned = pruneGraph(full, 2);
  assert.deepEqual(pruned.nodes.map((n) => n.id).sort(), ['A', 'B']);
  // 被裁掉的 C 相关的边应一并丢弃
  assert.ok(pruned.edges.every((e) => e.source !== 'C' && e.target !== 'C'));
});

test('buildGraph 传 resolver:同义词/变体合并成单个主题节点', () => {
  const entries = [
    makeEntry('2024-03-01', [{ tags: ['晨跑'], category: 'health' }]),
    makeEntry('2024-03-02', [{ tags: ['夜跑'], category: 'health' }]),
    makeEntry('2024-03-03', [{ tags: ['慢跑'], category: 'health' }]),
  ];
  const g = buildGraph(entries, themeResolver(entries));
  assert.equal(g.nodes.length, 1); // 晨跑/夜跑/慢跑 → 一个节点
  assert.equal(g.nodes[0].label, '跑步');
  assert.equal(g.nodes[0].weight, 3);
  assert.equal(g.nodes[0].days, 3);
  assert.deepEqual(g.nodes[0].aliases, ['夜跑', '慢跑', '晨跑', '跑步'].sort());
});

test('buildGraph 传 resolver:同条记录内不同主题按 themeId 共现连边', () => {
  const entries = [
    makeEntry('2024-03-01', [
      { tags: ['晨跑'], category: 'health' },
      { tags: ['看书'], category: 'learning' },
    ]),
  ];
  const resolver = themeResolver(entries);
  const g = buildGraph(entries, resolver);
  assert.equal(g.edges.length, 1);
  const names = [g.edges[0].source, g.edges[0].target].map((id) => resolver.label(id)).sort();
  assert.deepEqual(names, ['读书', '跑步']); // 看书→读书、晨跑→跑步
});

test('resolverFromThemes:构造的 resolver 能合并同义词并映射规范名', () => {
  const entries = [
    makeEntry('2024-03-01', [{ tags: ['晨跑'], category: 'health' }]),
    makeEntry('2024-03-02', [{ tags: ['夜跑'], category: 'health' }]),
  ];
  const themes = deriveThemes(entries, '2024-03-10T00:00:00.000Z');
  const g = buildGraph(entries, resolverFromThemes(themes));
  assert.equal(g.nodes.length, 1);
  assert.equal(g.nodes[0].label, '跑步');
  assert.equal(g.nodes[0].weight, 2);
});

test('buildGraph 不传 resolver 时行为不变(节点键=原始标签)', () => {
  const g = buildGraph([makeEntry('2024-03-01', [{ tags: ['晨跑'] }])]);
  assert.equal(g.nodes[0].id, '晨跑');
  assert.equal(g.nodes[0].label, '晨跑');
  assert.equal(g.nodes[0].aliases, undefined);
});

test('growthDelta:新记录带来新主题 → newThemes 计数', () => {
  const before = [makeEntry('2024-03-01', [{ tags: ['晨跑'], category: 'health' }])];
  const prev = deriveThemes(before, '2024-03-10T00:00:00.000Z');
  const newEntry = makeEntry('2024-03-02', [{ tags: ['看书'], category: 'learning' }]); // 新主题 读书
  const after = [...before, newEntry];
  const next = deriveThemes(after, '2024-03-10T00:00:00.000Z');
  const d = growthDelta(prev, next, before, after);
  assert.equal(d.newThemes, 1); // 读书
  assert.equal(d.newLinks, 0); // 没有共现
});

test('growthDelta:两已有主题首次共现 → newLinks=1,newThemes=0', () => {
  const before = [
    makeEntry('2024-03-01', [{ tags: ['晨跑'], category: 'health' }]),
    makeEntry('2024-03-02', [{ tags: ['看书'], category: 'learning' }]),
  ];
  const prev = deriveThemes(before, '2024-03-10T00:00:00.000Z');
  // 同一条记录里 跑步 + 读书 首次共现
  const newEntry = makeEntry('2024-03-03', [
    { tags: ['夜跑'], category: 'health' },
    { tags: ['阅读'], category: 'learning' },
  ]);
  const after = [...before, newEntry];
  const next = deriveThemes(after, '2024-03-10T00:00:00.000Z');
  const d = growthDelta(prev, next, before, after);
  assert.equal(d.newThemes, 0); // 主题都已存在
  assert.equal(d.newLinks, 1); // 新连起一条
});

test('growthDelta:重复已有的记录 → 无新增,返回 0/0', () => {
  const before = [
    makeEntry('2024-03-01', [
      { tags: ['晨跑'], category: 'health' },
      { tags: ['看书'], category: 'learning' },
    ]),
  ];
  const prev = deriveThemes(before, '2024-03-10T00:00:00.000Z');
  const newEntry = makeEntry('2024-03-02', [
    { tags: ['夜跑'], category: 'health' }, // 已有主题
    { tags: ['阅读'], category: 'learning' }, // 已有主题,且已共现过
  ]);
  const after = [...before, newEntry];
  const next = deriveThemes(after, '2024-03-10T00:00:00.000Z');
  const d = growthDelta(prev, next, before, after);
  assert.equal(d.newThemes, 0);
  assert.equal(d.newLinks, 0);
});

test('networkInsights:最活跃主题/最紧密联系用规范名,新主题按 firstDate 门槛', () => {
  // 全量记录(用于派生 themes,含 firstDate);其中 读书 首次出现在 03-05(本期内)
  const all = [
    makeEntry('2024-02-20', [{ tags: ['晨跑'], category: 'health' }]), // 跑步 firstDate=02-20(期外)
    makeEntry('2024-03-05', [
      { tags: ['夜跑'], category: 'health' },
      { tags: ['看书'], category: 'learning' }, // 读书 首次=03-05(期内)
    ]),
    makeEntry('2024-03-06', [
      { tags: ['慢跑'], category: 'health' },
      { tags: ['阅读'], category: 'learning' },
    ]),
  ];
  const themes = deriveThemes(all, '2024-03-10T00:00:00.000Z');
  const start = '2024-03-01';
  const period = all.filter((e) => e.date >= start);
  const ni = networkInsights(period, themes, start);

  assert.equal(ni.topTheme?.label, '跑步'); // 期内跑步 weight=2 ≥ 读书 2,平局按 id 稳定;至少是规范名
  assert.ok(ni.topTheme && !ni.topTheme.id.includes(' ')); // 是 themeId,label 已是规范名
  assert.ok(ni.topLink); // 跑步 × 读书 共现
  assert.deepEqual([ni.topLink!.aLabel, ni.topLink!.bLabel].sort(), ['读书', '跑步']);
  assert.equal(ni.topLink!.weight, 2); // 03-05 与 03-06 各一次
  // 新主题:读书(firstDate 03-05 在期内);跑步 firstDate 02-20 在期外 → 不算
  assert.deepEqual(ni.newThemes.map((t) => t.canonicalName), ['读书']);
  assert.equal(ni.themeCount, 2);
  assert.equal(ni.linkCount, 1);
});

test('networkInsights:周期内无记录 → 全空/0', () => {
  const all = [makeEntry('2024-02-01', [{ tags: ['晨跑'], category: 'health' }])];
  const themes = deriveThemes(all, '2024-03-10T00:00:00.000Z');
  const ni = networkInsights([], themes, '2024-03-01');
  assert.equal(ni.topTheme, null);
  assert.equal(ni.topLink, null);
  assert.deepEqual(ni.newThemes, []); // 跑步 firstDate 02-01 在期外
  assert.equal(ni.themeCount, 0);
  assert.equal(ni.linkCount, 0);
});

test('graphStats 给出概览数字', () => {
  const entries = [
    makeEntry('2024-03-01', [
      { tags: ['阅读'] },
      { tags: ['阅读'] },
      { tags: ['写作'] },
    ]),
  ];
  const stats = graphStats(buildGraph(entries));
  assert.equal(stats.themeCount, 2);
  assert.equal(stats.linkCount, 1);
  assert.equal(stats.topTheme!.id, '阅读');
});
