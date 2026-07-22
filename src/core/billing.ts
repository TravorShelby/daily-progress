/**
 * 支付接口(纯类型/接口,零依赖)。真实实现在 service 层(services/billing.ts)——
 * 与 analyzer 一样「接口化 + 可替换」:现在用 DevBillingProvider(购买即解锁,可离线测),
 * 等有开发者账号 + 原生打包时接 RevenueCat 只需实现同一接口,业务逻辑一行不动。
 */
import type { Entitlement, PlanId, PricingPlan } from './entitlement';

export type PurchaseResult = {
  ok: boolean;
  /** 成功时携带新权益,由 store 层落库。 */
  entitlement?: Entitlement;
  /** 失败/取消时的说明(展示给用户)。 */
  message?: string;
};

export interface BillingProvider {
  /** 可购买档位。真实实现从商店拉本地化价格;Dev 直接返回 PRICING。 */
  getPlans(): Promise<PricingPlan[]>;
  /** 购买某档;取消/失败返回 ok:false。 */
  purchase(planId: PlanId): Promise<PurchaseResult>;
  /** 恢复购买(换机/重装后重新校验商店凭证)。 */
  restore(): Promise<PurchaseResult>;
}
