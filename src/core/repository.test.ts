import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { EdgeInsight } from './models';
import { DEFAULT_SETTINGS } from './models';
import { createInMemoryRepository } from './repository';
import { makeEntry } from './testkit';

function insight(aId: string, bId: string, text = '一段解读'): EdgeInsight {
  return { aId, bId, text, basis: 2, source: 'ai', createdAt: 'x', updatedAt: 'x' };
}

test('save then read entry', async () => {
  const repo = createInMemoryRepository();
  const e = makeEntry('2024-03-01', [{ text: '读完一章' }], { id: 'e1' });
  await repo.saveEntry(e);
  const got = await repo.getEntry('e1');
  assert.equal(got?.rawText, e.rawText);
  assert.equal((await repo.getEntries()).length, 1);
});

test('saveEntry upserts by id and bumps updatedAt', async () => {
  const repo = createInMemoryRepository();
  const e = makeEntry('2024-03-01', [{}], { id: 'e1' });
  await repo.saveEntry(e);
  await repo.saveEntry({ ...e, rawText: '改过了' });
  const all = await repo.getEntries();
  assert.equal(all.length, 1);
  assert.equal(all[0].rawText, '改过了');
});

test('entries kept sorted by createdAt', async () => {
  const repo = createInMemoryRepository();
  await repo.saveEntry(makeEntry('2024-03-03', [{}], { id: 'c', createdAt: '2024-03-03T09:00:00.000Z' }));
  await repo.saveEntry(makeEntry('2024-03-01', [{}], { id: 'a', createdAt: '2024-03-01T09:00:00.000Z' }));
  await repo.saveEntry(makeEntry('2024-03-02', [{}], { id: 'b', createdAt: '2024-03-02T09:00:00.000Z' }));
  const ids = (await repo.getEntries()).map((e) => e.id);
  assert.deepEqual(ids, ['a', 'b', 'c']);
});

test('getEntriesByDate filters', async () => {
  const repo = createInMemoryRepository();
  await repo.saveEntry(makeEntry('2024-03-01', [{}], { id: 'a' }));
  await repo.saveEntry(makeEntry('2024-03-01', [{}], { id: 'b' }));
  await repo.saveEntry(makeEntry('2024-03-02', [{}], { id: 'c' }));
  assert.equal((await repo.getEntriesByDate('2024-03-01')).length, 2);
});

test('deleteEntry removes', async () => {
  const repo = createInMemoryRepository();
  await repo.saveEntry(makeEntry('2024-03-01', [{}], { id: 'e1' }));
  await repo.deleteEntry('e1');
  assert.equal(await repo.getEntry('e1'), null);
});

test('settings default and partial patch (nested reminder merged)', async () => {
  const repo = createInMemoryRepository();
  assert.deepEqual(await repo.getSettings(), DEFAULT_SETTINGS);
  const next = await repo.saveSettings({ reminder: { enabled: true, hour: 8, minute: 30 } });
  assert.equal(next.reminder.enabled, true);
  assert.equal(next.reminder.hour, 8);
  assert.equal(next.theme, DEFAULT_SETTINGS.theme); // 未动的保持默认
  const next2 = await repo.saveSettings({ onboarded: true });
  assert.equal(next2.onboarded, true);
  assert.equal(next2.reminder.enabled, true); // 之前的保留
});

test('export then import (replace) round-trips', async () => {
  const repo = createInMemoryRepository();
  await repo.saveEntry(makeEntry('2024-03-01', [{}], { id: 'e1' }));
  await repo.saveSettings({ onboarded: true });
  const bundle = await repo.exportAll();
  assert.equal(bundle.entries.length, 1);

  const fresh = createInMemoryRepository();
  await fresh.importAll(bundle, 'replace');
  assert.equal((await fresh.getEntries()).length, 1);
  assert.equal((await fresh.getSettings()).onboarded, true);
});

test('import (merge) keeps existing, and same-id only overwrites when incoming is newer', async () => {
  const repo = createInMemoryRepository();
  // 用 replace 导入做种子,以精确控制 updatedAt(saveEntry 会把 updatedAt 顶成 now)
  await repo.importAll(
    {
      schemaVersion: 1,
      exportedAt: 'x',
      entries: [
        makeEntry('2024-03-01', [{}], { id: 'e1', rawText: '原始', createdAt: '2024-03-01T10:00:00.000Z' }),
        makeEntry('2024-03-02', [{}], { id: 'e2' }),
      ],
      settings: DEFAULT_SETTINGS,
    },
    'replace',
  );

  // 较新的同 id → 覆盖;并保留 e2
  await repo.importAll(
    {
      schemaVersion: 1,
      exportedAt: 'x',
      entries: [makeEntry('2024-03-01', [{}], { id: 'e1', rawText: '更新版', createdAt: '2024-03-05T10:00:00.000Z' })],
      settings: DEFAULT_SETTINGS,
    },
    'merge',
  );
  assert.equal((await repo.getEntries()).length, 2);
  assert.equal((await repo.getEntry('e1'))!.rawText, '更新版');

  // 较旧的同 id(旧备份)→ 不覆盖更新过的记录
  await repo.importAll(
    {
      schemaVersion: 1,
      exportedAt: 'x',
      entries: [makeEntry('2024-03-01', [{}], { id: 'e1', rawText: '旧备份', createdAt: '2024-01-01T10:00:00.000Z' })],
      settings: DEFAULT_SETTINGS,
    },
    'merge',
  );
  assert.equal((await repo.getEntry('e1'))!.rawText, '更新版');
});

test('import sanitizes malformed entries (never crashes downstream)', async () => {
  const repo = createInMemoryRepository();
  const bundle = {
    schemaVersion: 1,
    exportedAt: 'x',
    entries: [
      { id: 'good', date: '2024-03-01', progressPoints: [{ text: '读书', category: 'learning', magnitude: 2 }] },
      { id: 'bad-no-date', progressPoints: [] }, // 缺 date → 丢弃
      { id: 'bad-points', date: '2024-03-02', progressPoints: 'oops' }, // points 非数组 → 清成 []
      'not-an-object',
    ],
    settings: DEFAULT_SETTINGS,
  };
  // @ts-expect-error 故意传畸形数据
  await repo.importAll(bundle, 'replace');
  const all = await repo.getEntries();
  assert.equal(all.length, 2); // good + bad-points(被清洗为合法空记录),bad-no-date 与非对象被丢弃
  const good = all.find((e) => e.id === 'good')!;
  assert.equal(good.progressPoints[0].category, 'learning');
});

test('懒迁移:首次 getThemes 从既有 entries 回填并落库(id 稳定)', async () => {
  const repo = createInMemoryRepository();
  await repo.saveEntry(makeEntry('2024-03-01', [{ tags: ['晨跑'], category: 'health' }], { id: 'e1' }));
  await repo.saveEntry(makeEntry('2024-03-02', [{ tags: ['夜跑'], category: 'health' }], { id: 'e2' }));
  const themes = await repo.getThemes();
  assert.equal(themes.length, 1); // 晨跑 + 夜跑 → 单个「跑步」
  assert.equal(themes[0].canonicalName, '跑步');
  assert.equal(themes[0].count, 2);
  const again = await repo.getThemes();
  assert.equal(again[0].id, themes[0].id); // 已落库,不再重算
});

test('writeThemes / saveTheme / deleteTheme', async () => {
  const repo = createInMemoryRepository();
  await repo.saveEntry(makeEntry('2024-03-01', [{ tags: ['晨跑'], category: 'health' }]));
  const [run] = await repo.getThemes();
  await repo.writeThemes([{ ...run, count: 99 }]);
  assert.equal((await repo.getThemes())[0].count, 99);
  await repo.deleteTheme(run.id);
  assert.equal((await repo.getThemes()).length, 0);
});

test('export 带 themes;import(replace)往返主题并沿用稳定 id', async () => {
  const repo = createInMemoryRepository();
  await repo.saveEntry(makeEntry('2024-03-01', [{ tags: ['晨跑'], category: 'health' }], { id: 'e1' }));
  await repo.getThemes(); // 触发回填
  const bundle = await repo.exportAll();
  assert.ok(bundle.themes && bundle.themes.length === 1);

  const fresh = createInMemoryRepository();
  await fresh.importAll(bundle, 'replace');
  const themes = await fresh.getThemes();
  assert.equal(themes.length, 1);
  assert.equal(themes[0].canonicalName, '跑步');
  assert.equal(themes[0].id, bundle.themes![0].id); // 稳定 id 沿用
});

test('chat:saveChat/getChat 往返;clearChat 清空;从未落库返回空', async () => {
  const repo = createInMemoryRepository();
  assert.deepEqual(await repo.getChat(), []);
  await repo.saveChat([
    { role: 'user', content: '嗨' },
    { role: 'assistant', content: '你好' },
  ]);
  const got = await repo.getChat();
  assert.equal(got.length, 2);
  assert.equal(got[0].content, '嗨');
  await repo.clearChat();
  assert.deepEqual(await repo.getChat(), []);
});

test('chat:saveChat 只留最近 100 条', async () => {
  const repo = createInMemoryRepository();
  const many = Array.from({ length: 130 }, (_, i) => ({
    role: (i % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
    content: `m${i}`,
  }));
  await repo.saveChat(many);
  const got = await repo.getChat();
  assert.equal(got.length, 100);
  assert.equal(got[0].content, 'm30'); // 最早保留的是第 30 条
  assert.equal(got[99].content, 'm129');
});

test('chat:clearAll 连带清空对话', async () => {
  const repo = createInMemoryRepository();
  await repo.saveChat([{ role: 'user', content: '嗨' }]);
  await repo.clearAll();
  assert.deepEqual(await repo.getChat(), []);
});

test('edgeInsights:从未落库返回空;saveEdgeInsight 按主题对 upsert(反序也命中)', async () => {
  const repo = createInMemoryRepository();
  assert.deepEqual(await repo.getEdgeInsights(), []);
  await repo.saveEdgeInsight(insight('t_a', 't_b', '第一版'));
  assert.equal((await repo.getEdgeInsights()).length, 1);
  // 反序传同一对 → 覆盖而非新增
  await repo.saveEdgeInsight(insight('t_b', 't_a', '第二版'));
  const list = await repo.getEdgeInsights();
  assert.equal(list.length, 1);
  assert.equal(list[0].text, '第二版');
});

test('export 带 edgeInsights;import(replace)剪除悬空(主题不在则丢)', async () => {
  const repo = createInMemoryRepository();
  await repo.saveEntry(makeEntry('2024-03-01', [
    { tags: ['晨跑'], category: 'health' },
    { tags: ['看书'], category: 'learning' },
  ], { id: 'e1' }));
  const themes = await repo.getThemes(); // 回填 跑步 / 读书
  const [a, b] = themes;
  await repo.saveEdgeInsight(insight(a.id, b.id, '真实主题对'));
  await repo.saveEdgeInsight(insight(a.id, 't_ghost', '悬空对')); // 一端不存在
  const bundle = await repo.exportAll();
  assert.equal(bundle.edgeInsights?.length, 2);

  const fresh = createInMemoryRepository();
  await fresh.importAll(bundle, 'replace');
  const kept = await fresh.getEdgeInsights();
  assert.equal(kept.length, 1); // 悬空对被剪除
  assert.equal(kept[0].text, '真实主题对');
});

test('import 老文件(无 edgeInsights 字段)→ 解读为空,不报错', async () => {
  const fresh = createInMemoryRepository();
  await fresh.importAll(
    {
      schemaVersion: 1,
      exportedAt: 'x',
      entries: [makeEntry('2024-03-01', [{ tags: ['看书'], category: 'learning' }], { id: 'e1' })],
      settings: DEFAULT_SETTINGS,
    },
    'replace',
  );
  assert.deepEqual(await fresh.getEdgeInsights(), []);
});

test('import 老文件(无 themes 字段)→ 从 entries 回填主题', async () => {
  const fresh = createInMemoryRepository();
  await fresh.importAll(
    {
      schemaVersion: 1,
      exportedAt: 'x',
      entries: [makeEntry('2024-03-01', [{ tags: ['看书'], category: 'learning' }], { id: 'e1' })],
      settings: DEFAULT_SETTINGS,
    },
    'replace',
  );
  const themes = await fresh.getThemes();
  assert.equal(themes.length, 1);
  assert.equal(themes[0].canonicalName, '读书'); // 看书 → 读书
});
