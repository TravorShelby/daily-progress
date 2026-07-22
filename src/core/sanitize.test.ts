import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  coerceEdgeInsight,
  coerceEntitlement,
  coerceEntry,
  coerceTheme,
  sanitizeChatMessages,
  sanitizeEdgeInsights,
  sanitizeEntries,
  sanitizeThemes,
} from './sanitize';

function baseEntry(extra: Record<string, unknown>) {
  return {
    id: 'e1',
    date: '2024-03-01',
    createdAt: '2024-03-01T10:00:00.000Z',
    rawText: '今天读书',
    progressPoints: [{ text: '读完一章', category: 'learning', magnitude: 2, tags: [] }],
    analysis: { summary: 's', encouragement: 'e', score: 50 },
    ...extra,
  };
}

test('coerceEntitlement:合法权益原样保留', () => {
  const ok = coerceEntitlement({
    tier: 'pro',
    source: 'purchase',
    expiresAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2024-03-01T00:00:00.000Z',
  });
  assert.deepEqual(ok, {
    tier: 'pro',
    source: 'purchase',
    expiresAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2024-03-01T00:00:00.000Z',
  });
});

test('coerceEntitlement:畸形字段回退免费/安全默认', () => {
  // 非对象 → 免费默认
  assert.equal(coerceEntitlement(null).tier, 'free');
  assert.equal(coerceEntitlement('nope').tier, 'free');
  // 坏 tier → free
  assert.equal(coerceEntitlement({ tier: 'gold' }).tier, 'free');
  // 坏 source → none
  assert.equal(coerceEntitlement({ tier: 'pro', source: 'hack' }).source, 'none');
  // 坏 expiresAt(非字符串/非 null)→ null
  assert.equal(coerceEntitlement({ tier: 'pro', expiresAt: 123 }).expiresAt, null);
  // 缺字段 → 全部安全默认
  const bare = coerceEntitlement({ tier: 'pro' });
  assert.equal(bare.source, 'none');
  assert.equal(bare.expiresAt, null);
  assert.equal(typeof bare.updatedAt, 'string');
});

test('preserves real AI provenance (claude/deepseek/custom)', () => {
  for (const by of ['claude', 'deepseek', 'custom'] as const) {
    const e = coerceEntry(baseEntry({ analyzedBy: by }));
    assert.equal(e?.analyzedBy, by);
  }
});

test('unknown analyzedBy falls back to heuristic', () => {
  assert.equal(coerceEntry(baseEntry({ analyzedBy: 'gpt-9000' }))?.analyzedBy, 'heuristic');
  assert.equal(coerceEntry(baseEntry({ analyzedBy: undefined }))?.analyzedBy, 'heuristic');
});

test('drops entries with invalid date, keeps valid ones', () => {
  const out = sanitizeEntries([
    baseEntry({ analyzedBy: 'deepseek' }),
    { id: 'bad', progressPoints: [] }, // 缺 date → 丢弃
    'not-an-object',
  ]);
  assert.equal(out.length, 1);
  assert.equal(out[0].analyzedBy, 'deepseek');
});

test('coerceTheme:缺规范名丢弃;别名去重且含规范名;非法字段回退', () => {
  assert.equal(coerceTheme({ id: 't1', canonicalName: '  ' }), null);
  const t = coerceTheme({
    id: 't1',
    canonicalName: '跑步',
    aliases: ['晨跑', '晨跑', 42, '  '],
    category: 'nope',
    source: 'weird',
    count: -3,
    days: 2.6,
    firstDate: 'bad',
    lastDate: '2024-03-02',
  });
  assert.ok(t);
  assert.equal(t?.category, 'life'); // 非法类别回退
  assert.equal(t?.source, 'alias'); // 非法来源回退
  assert.equal(t?.count, 0); // 负数 → 0
  assert.equal(t?.days, 3); // round(2.6)
  assert.equal(t?.firstDate, ''); // 非法日期 → 空
  assert.equal(t?.lastDate, '2024-03-02');
  assert.ok(t?.aliases.includes('跑步')); // 含规范名
  assert.equal(t?.aliases.filter((a) => a === '晨跑').length, 1); // 去重
});

test('sanitizeThemes:丢弃畸形、按 id 去重', () => {
  const out = sanitizeThemes([
    { id: 't1', canonicalName: '跑步' },
    { id: 't1', canonicalName: '重复id' }, // 同 id → 丢弃
    { canonicalName: '' }, // 无规范名 → 丢弃
    'x',
  ]);
  assert.equal(out.length, 1);
  assert.equal(out[0].canonicalName, '跑步');
});

test('coerceEdgeInsight:缺端点/自环/空文本丢弃;规范序;非法来源回退', () => {
  assert.equal(coerceEdgeInsight({ aId: 't_a', bId: '', text: 'x' }), null); // 缺端点
  assert.equal(coerceEdgeInsight({ aId: 't_a', bId: 't_a', text: 'x' }), null); // 自环
  assert.equal(coerceEdgeInsight({ aId: 't_a', bId: 't_b', text: '  ' }), null); // 空文本
  const i = coerceEdgeInsight({
    aId: 't_b',
    bId: 't_a', // 反序 → 规范化为 a<b
    text: '一段解读',
    basis: -1,
    source: 'weird',
  });
  assert.ok(i);
  assert.equal(i?.aId, 't_a');
  assert.equal(i?.bId, 't_b');
  assert.equal(i?.basis, 0); // 负数 → 0
  assert.equal(i?.source, 'heuristic'); // 非法来源回退
});

test('sanitizeChatMessages:丢非法 role / 空内容,保序', () => {
  const out = sanitizeChatMessages([
    { role: 'user', content: '嗨' },
    { role: 'assistant', content: '你好' },
    { role: 'system', content: '非法角色 → 丢' },
    { role: 'user', content: '   ' }, // 空内容 → 丢
    { content: '缺 role → 丢' },
    'x',
  ]);
  assert.equal(out.length, 2);
  assert.deepEqual(out.map((m) => m.role), ['user', 'assistant']);
  assert.equal(out[0].content, '嗨');
  assert.deepEqual(sanitizeChatMessages('nope'), []);
});

test('sanitizeEdgeInsights:丢畸形、按规范序主题对去重', () => {
  const out = sanitizeEdgeInsights([
    { aId: 't_a', bId: 't_b', text: '第一' },
    { aId: 't_b', bId: 't_a', text: '反序同一对 → 丢' }, // 同对(规范序)→ 去重
    { aId: 't_a', bId: 't_c', text: '另一对' },
    { aId: 't_x', text: '缺端点 → 丢' },
    'x',
  ]);
  assert.equal(out.length, 2);
  assert.equal(out[0].text, '第一');
});
