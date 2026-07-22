import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  canUse,
  describeEntitlement,
  type Entitlement,
  type Feature,
  FREE_ENTITLEMENT,
  grantPro,
  isPro,
  PRICING,
  PRO_PERKS,
  toFree,
} from './entitlement';

const NOW = '2024-03-10T00:00:00.000Z';
const FEATURES: Feature[] = ['graphFullHistory', 'connectionInsight', 'deepReview', 'dataExport'];

function pro(expiresAt: string | null): Entitlement {
  return grantPro('purchase', expiresAt, NOW);
}

test('isPro:免费永远 false', () => {
  assert.equal(isPro(FREE_ENTITLEMENT, NOW), false);
  assert.equal(isPro(toFree(NOW), NOW), false);
});

test('isPro:pro 无到期(null)恒 true', () => {
  assert.equal(isPro(pro(null), NOW), true);
});

test('isPro:pro 未来到期 true、已过期 false、边界(等于 now)false', () => {
  assert.equal(isPro(pro('2024-04-01T00:00:00.000Z'), NOW), true); // 未来
  assert.equal(isPro(pro('2024-01-01T00:00:00.000Z'), NOW), false); // 已过
  assert.equal(isPro(pro(NOW), NOW), false); // 恰好到期(> 比较)→ 视为过期
});

test('canUse:四道墙均与 isPro 一致', () => {
  const active = pro(null);
  const expired = pro('2024-01-01T00:00:00.000Z');
  for (const f of FEATURES) {
    assert.equal(canUse(f, active, NOW), true, `${f} 应对会员开放`);
    assert.equal(canUse(f, FREE_ENTITLEMENT, NOW), false, `${f} 应对免费关闭`);
    assert.equal(canUse(f, expired, NOW), false, `${f} 过期应关闭`);
  }
});

test('grantPro / toFree 形态正确', () => {
  const g = grantPro('dev', '2025-01-01T00:00:00.000Z', NOW);
  assert.deepEqual(g, {
    tier: 'pro',
    source: 'dev',
    expiresAt: '2025-01-01T00:00:00.000Z',
    updatedAt: NOW,
  });
  const f = toFree(NOW);
  assert.equal(f.tier, 'free');
  assert.equal(f.expiresAt, null);
  assert.equal(f.updatedAt, NOW);
});

test('describeEntitlement:免费 / 永久 / 有到期 / 已过期', () => {
  assert.equal(describeEntitlement(FREE_ENTITLEMENT, NOW), '免费版');
  assert.equal(describeEntitlement(pro(null), NOW), '会员 · 永久');
  assert.equal(
    describeEntitlement(pro('2024-08-01T00:00:00.000Z'), NOW),
    '会员 · 有效期至 2024-08-01',
  );
  assert.equal(describeEntitlement(pro('2024-01-01T00:00:00.000Z'), NOW), '会员已过期');
});

test('定价与权益点非空,含主推年费', () => {
  assert.ok(PRO_PERKS.length >= 3);
  const yearly = PRICING.find((p) => p.id === 'yearly');
  assert.ok(yearly);
  assert.equal(yearly?.highlight, true); // 年费主推高亮
});
