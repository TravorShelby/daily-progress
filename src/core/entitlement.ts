/**
 * 会员权益(entitlement)——纯 TS、零 RN/Expo、不调 `new Date()`。
 * 判定用注入的 `now: string`(ISO)只做字符串比较,时间戳由 service/store 层生成
 * (与 analyzer 一致)。真实支付在 service 层(见 billing.ts / services/billing.ts),
 * 本文件只管「什么算 Pro、哪些能力要 Pro」这套确定性业务规则。
 */

export type Tier = 'free' | 'pro';

/** 权益来源:none=免费默认;purchase=真实内购;promo=兑换/种子特权;dev=开发解锁。 */
export type EntitlementSource = 'none' | 'purchase' | 'promo' | 'dev';

export type Entitlement = {
  tier: Tier;
  source: EntitlementSource;
  /** ISO 到期时间;null = 永久(免费默认 / 终身特权),永不过期。 */
  expiresAt: string | null;
  /** 上次更新时间(审计用)。 */
  updatedAt: string;
};

/** 免费默认权益。updatedAt 用纪元零点,避免在 core 里生成时间。 */
export const FREE_ENTITLEMENT: Entitlement = {
  tier: 'free',
  source: 'none',
  expiresAt: null,
  updatedAt: '1970-01-01T00:00:00.000Z',
};

/** Pro 是否生效:tier 为 pro 且未过期(null=永久)。到期即视为免费。 */
export function isPro(ent: Entitlement, now: string): boolean {
  if (ent.tier !== 'pro') return false;
  if (ent.expiresAt === null) return true;
  return ent.expiresAt > now; // 两端均 ISO,字典序比较即时间序
}

/** 付费墙管辖的能力(免费能力不在此列——绝不锁基础功能)。 */
export type Feature =
  | 'graphFullHistory' // 星图全量历史(免费只读近 FREE_GRAPH_DAYS 天)
  | 'connectionInsight' // 跨主题「连接解读」AI 洞察
  | 'deepReview' // 深度周/月成长报告
  | 'dataExport'; // 数据导出/备份

/**
 * 某能力当前是否可用。目前四道墙都要 Pro;保留 feature 形参,
 * 将来若做分级(如某能力免费限量)只改此处,不动各调用点。
 */
export function canUse(_feature: Feature, ent: Entitlement, now: string): boolean {
  return isPro(ent, now);
}

/** 免费层星图窗口天数(对齐 graph.tsx 的 '1m' = addDays(today, -29) = 30 天)。 */
export const FREE_GRAPH_DAYS = 30;

/** 授予 Pro(购买/开发解锁/兑换都走这)。expiresAt=null 表示永久。 */
export function grantPro(
  source: EntitlementSource,
  expiresAt: string | null,
  now: string,
): Entitlement {
  return { tier: 'pro', source, expiresAt, updatedAt: now };
}

/** 降级为免费(退订/到期/开发重置)。 */
export function toFree(now: string): Entitlement {
  return { tier: 'free', source: 'none', expiresAt: null, updatedAt: now };
}

/** 一句话描述当前权益状态(设置页/升级页展示)。 */
export function describeEntitlement(ent: Entitlement, now: string): string {
  if (isPro(ent, now)) {
    return ent.expiresAt === null ? '会员 · 永久' : `会员 · 有效期至 ${ent.expiresAt.slice(0, 10)}`;
  }
  // tier 为 pro 但已过期 → 明确提示,而非笼统「免费版」
  if (ent.tier === 'pro' && ent.expiresAt !== null && ent.expiresAt <= now) return '会员已过期';
  return '免费版';
}

// ── 定价与权益点(升级页展示) ─────────────────────────────────────────
// 数字为占位假设,来自 docs/06-membership-strategy.md §4;实际以商店本地化价格为准。
export type PlanId = 'monthly' | 'yearly';

export type PricingPlan = {
  id: PlanId;
  title: string;
  price: string;
  note?: string;
  /** 主推档(视觉高亮)。 */
  highlight?: boolean;
};

export const PRICING: PricingPlan[] = [
  { id: 'monthly', title: '月度会员', price: '¥25 / 月' },
  { id: 'yearly', title: '年度会员', price: '¥128 / 年', note: '看见一整年的自己', highlight: true },
];

/** Pro 权益点——四道墙的人话 + 即将到来。 */
export const PRO_PERKS: string[] = [
  '完整成长星图:全部历史、自由回溯,不止近 30 天',
  '跨主题连接解读:AI 看见你正在形成的模式',
  '深度周报 / 月报:更长的时间尺度里,你在怎样变好',
  '数据导出与备份:你的成长记录,随时带走',
  '云同步 · 无水印分享卡片(即将到来)',
];
