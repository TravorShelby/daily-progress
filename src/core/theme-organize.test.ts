import assert from 'node:assert/strict';
import { test } from 'node:test';

import { findThemeByName, mergeThemes, renameTheme } from './theme-organize';
import { makeEntry } from './testkit';
import { deriveThemes } from './themes';

const NOW = '2024-03-10T00:00:00.000Z';

/** 造一组主题:跑步(晨跑/夜跑)、读书(看书/阅读)。 */
function seed() {
  const entries = [
    makeEntry('2024-03-01', [{ tags: ['晨跑'], category: 'health' }]),
    makeEntry('2024-03-02', [{ tags: ['夜跑'], category: 'health' }]),
    makeEntry('2024-03-03', [{ tags: ['看书'], category: 'learning' }]),
    makeEntry('2024-03-04', [{ tags: ['阅读'], category: 'learning' }]),
  ];
  return { entries, themes: deriveThemes(entries, NOW) };
}

test('findThemeByName:规范名 / 别名 / 同义词兜底 / 未命中', () => {
  const { themes } = seed();
  assert.equal(findThemeByName(themes, '跑步')?.canonicalName, '跑步'); // 规范名
  assert.equal(findThemeByName(themes, '晨跑')?.canonicalName, '跑步'); // 别名
  assert.equal(findThemeByName(themes, '看书')?.canonicalName, '读书'); // 同义词→读书
  assert.equal(findThemeByName(themes, '从没出现过'), null);
});

test('renameTheme:改名成功、id 稳定、旧 tag 仍归新名', () => {
  const { entries, themes } = seed();
  const run = findThemeByName(themes, '跑步')!;
  const res = renameTheme(entries, themes, run.id, '晨间跑步', NOW);
  assert.ok(res.ok);
  const renamed = res.themes.find((t) => t.id === run.id)!;
  assert.equal(renamed.canonicalName, '晨间跑步'); // 名字变了
  assert.equal(renamed.id, run.id); // id 稳定
  assert.equal(renamed.source, 'manual');
  assert.equal(renamed.count, 2); // 晨跑+夜跑 仍归此主题(统计不丢)
  assert.ok(renamed.aliases.includes('晨间跑步'));
});

test('renameTheme:撞到另一个已有主题名 → 拒绝(引导合并)', () => {
  const { entries, themes } = seed();
  const run = findThemeByName(themes, '跑步')!;
  const res = renameTheme(entries, themes, run.id, '读书', NOW); // 读书已存在
  assert.equal(res.ok, false);
  assert.match(res.message, /合并/);
  assert.deepEqual(res.themes, themes); // 未改动
});

test('renameTheme:空名 / 同名 / 找不到 → no-op', () => {
  const { entries, themes } = seed();
  const run = findThemeByName(themes, '跑步')!;
  assert.equal(renameTheme(entries, themes, run.id, '  ', NOW).ok, false);
  assert.equal(renameTheme(entries, themes, run.id, '跑步', NOW).ok, false);
  assert.equal(renameTheme(entries, themes, 't_missing', '新名', NOW).ok, false);
});

test('mergeThemes:别名折入、from 消失、旧 tag 归 into、统计合并', () => {
  const { entries, themes } = seed();
  const from = findThemeByName(themes, '读书')!;
  const into = findThemeByName(themes, '跑步')!;
  const res = mergeThemes(entries, themes, from.id, into.id, NOW);
  assert.ok(res.ok);
  assert.equal(res.themes.length, 1); // 只剩一个主题
  const merged = res.themes[0];
  assert.equal(merged.id, into.id); // 保留 into
  assert.equal(merged.count, 4); // 晨跑+夜跑+看书+阅读 全归一
  assert.equal(merged.source, 'manual');
  assert.equal(
    res.themes.find((t) => t.id === from.id),
    undefined, // from 消失
  );
});

test('mergeThemes:自并 / 缺失 → 拒绝', () => {
  const { entries, themes } = seed();
  const run = findThemeByName(themes, '跑步')!;
  assert.equal(mergeThemes(entries, themes, run.id, run.id, NOW).ok, false); // 自并
  assert.equal(mergeThemes(entries, themes, run.id, 't_missing', NOW).ok, false); // 缺失
});

test('确定性:renameTheme 同输入两次结果相等', () => {
  const { entries, themes } = seed();
  const run = findThemeByName(themes, '跑步')!;
  const a = renameTheme(entries, themes, run.id, '晨间跑步', NOW);
  const b = renameTheme(entries, themes, run.id, '晨间跑步', NOW);
  assert.deepEqual(a.themes, b.themes);
});
