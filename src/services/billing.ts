/**
 * 支付服务实现。此层可用 Date / RN(与 core 纯层相对)。
 *
 * 现在:DevBillingProvider —— 「购买」即本地解锁,无真实收款,便于离线/Expo Go 全流程测试。
 * 以后:接入真实内购时,补全 RevenueCatBillingProvider(同一 BillingProvider 接口),
 *       让 createBillingProvider 返回它即可,entitlement 业务逻辑与四道墙一行不动。
 */
import type { BillingProvider, PurchaseResult } from '@/core/billing';
import { grantPro, type PlanId, PRICING, type PricingPlan } from '@/core/entitlement';

/** 从当前时刻推算到期 ISO(年费 +1 年 / 月费 +1 月)。 */
function expiryFromNow(planId: PlanId): string {
  const d = new Date();
  if (planId === 'yearly') d.setFullYear(d.getFullYear() + 1);
  else d.setMonth(d.getMonth() + 1);
  return d.toISOString();
}

/** 开发/占位实现:购买直接授予 Pro(source='dev'),不涉及真实收款。 */
export class DevBillingProvider implements BillingProvider {
  async getPlans(): Promise<PricingPlan[]> {
    return PRICING;
  }

  async purchase(planId: PlanId): Promise<PurchaseResult> {
    const now = new Date().toISOString();
    return { ok: true, entitlement: grantPro('dev', expiryFromNow(planId), now) };
  }

  async restore(): Promise<PurchaseResult> {
    // Dev 无真实凭证可查:恢复=重新授予一份年费 Pro。
    const now = new Date().toISOString();
    return { ok: true, entitlement: grantPro('dev', expiryFromNow('yearly'), now) };
  }
}

/**
 * 真实内购留桩(未接入)。接 RevenueCat 时在此实现:
 * getPlans 拉本地化 offerings;purchase 走 Purchases.purchasePackage 并从 customerInfo
 * 的 entitlement 到期时间构造 grantPro('purchase', expiresAt, now);restore 走 restorePurchases。
 */
export class RevenueCatBillingProvider implements BillingProvider {
  async getPlans(): Promise<PricingPlan[]> {
    throw new Error('RevenueCat 未接入');
  }
  async purchase(): Promise<PurchaseResult> {
    throw new Error('RevenueCat 未接入');
  }
  async restore(): Promise<PurchaseResult> {
    throw new Error('RevenueCat 未接入');
  }
}

/** 选择当前支付实现。现在恒为 Dev;接入真实内购后切到 RevenueCatBillingProvider。 */
export function createBillingProvider(): BillingProvider {
  return new DevBillingProvider();
}
