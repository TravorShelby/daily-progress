import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Brand, Radius, Spacing } from '@/constants/theme';
import {
  describeEntitlement,
  type PlanId,
  PRICING,
  PRO_PERKS,
} from '@/core/entitlement';
import { useTheme } from '@/hooks/use-theme';
import { useApp } from '@/store/app-context';

export default function PaywallScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { entitlement, isPro, purchase, restorePurchase, resetEntitlement } = useApp();
  const [busy, setBusy] = useState<PlanId | 'restore' | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const now = new Date().toISOString();

  async function onPurchase(planId: PlanId) {
    setBusy(planId);
    setMsg(null);
    try {
      const res = await purchase(planId);
      if (res.ok) {
        setMsg('已解锁会员,谢谢支持 🌱');
        setTimeout(() => router.back(), 700);
      } else {
        setMsg(res.message ?? '购买未完成');
      }
    } finally {
      setBusy(null);
    }
  }

  async function onRestore() {
    setBusy('restore');
    setMsg(null);
    try {
      const res = await restorePurchase();
      setMsg(res.ok ? '已恢复会员' : res.message ?? '没有可恢复的购买');
      if (res.ok) setTimeout(() => router.back(), 700);
    } finally {
      setBusy(null);
    }
  }

  return (
    <Screen>
      {/* 顶栏:关闭 */}
      <View style={styles.topBar}>
        <Pressable
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel="关闭"
          hitSlop={12}
        >
          <Ionicons name="close" size={26} color={theme.textSecondary} />
        </Pressable>
      </View>

      {/* 定位 */}
      <ThemedText type="title" style={styles.headline}>
        看见自己,一整年
      </ThemedText>
      <ThemedText type="small" style={{ color: theme.textSecondary, marginBottom: Spacing.four }}>
        免费版帮你养成习惯;会员解锁完整的成长 Wiki 与更深的反馈——你不是在记录生活,是在看见自己怎样变好。
      </ThemedText>

      {/* 权益点 */}
      <Card style={{ marginBottom: Spacing.four }}>
        {PRO_PERKS.map((perk) => (
          <View key={perk} style={styles.perkRow}>
            <Ionicons name="checkmark-circle" size={20} color={Brand.primary} />
            <ThemedText style={styles.perkText}>{perk}</ThemedText>
          </View>
        ))}
      </Card>

      {/* 已是会员:直接说明状态 */}
      {isPro ? (
        <Card style={{ marginBottom: Spacing.four, alignItems: 'center' }}>
          <Ionicons name="ribbon" size={28} color={Brand.primary} />
          <ThemedText type="smallBold" style={{ marginTop: Spacing.two }}>
            你已是会员 · {describeEntitlement(entitlement, now)}
          </ThemedText>
        </Card>
      ) : (
        <View style={styles.plans}>
          {PRICING.map((plan) => (
            <Pressable
              key={plan.id}
              onPress={() => onPurchase(plan.id)}
              disabled={busy !== null}
              accessibilityRole="button"
              style={[
                styles.plan,
                {
                  backgroundColor: theme.card,
                  borderColor: plan.highlight ? Brand.primary : theme.border,
                  borderWidth: plan.highlight ? 2 : StyleSheet.hairlineWidth,
                  opacity: busy !== null && busy !== plan.id ? 0.5 : 1,
                },
              ]}
            >
              {plan.highlight ? (
                <View style={[styles.badge, { backgroundColor: Brand.primary }]}>
                  <ThemedText type="small" style={{ color: '#FFFFFF' }}>
                    最超值
                  </ThemedText>
                </View>
              ) : null}
              <ThemedText type="smallBold">{plan.title}</ThemedText>
              <ThemedText type="title" style={{ marginVertical: Spacing.one }}>
                {plan.price}
              </ThemedText>
              {plan.note ? (
                <ThemedText type="small" style={{ color: theme.textSecondary }}>
                  {plan.note}
                </ThemedText>
              ) : null}
            </Pressable>
          ))}
        </View>
      )}

      {msg ? (
        <ThemedText
          type="smallBold"
          style={{ color: Brand.primary, textAlign: 'center', marginTop: Spacing.three }}
        >
          {msg}
        </ThemedText>
      ) : null}

      {!isPro ? (
        <Button
          label="恢复购买"
          variant="ghost"
          onPress={onRestore}
          loading={busy === 'restore'}
          style={{ marginTop: Spacing.three }}
        />
      ) : null}

      <ThemedText
        type="small"
        style={{ color: theme.muted, textAlign: 'center', marginTop: Spacing.four }}
      >
        订阅自动续期,可随时在商店后台取消。你的记录始终保存在本机。
      </ThemedText>

      {/* 开发模式:未接真实支付,购买直接解锁;并提供重置便于反复测试 */}
      {__DEV__ ? (
        <View style={[styles.devBox, { borderColor: theme.border }]}>
          <ThemedText type="small" style={{ color: theme.textSecondary }}>
            开发模式:购买将直接解锁(未接真实支付)。
          </ThemedText>
          <Button
            label="重置为免费"
            variant="secondary"
            onPress={() => {
              void resetEntitlement();
              setMsg('已重置为免费');
            }}
            style={{ marginTop: Spacing.two }}
          />
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  topBar: { alignItems: 'flex-end', marginBottom: Spacing.two },
  headline: { marginBottom: Spacing.two },
  perkRow: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.two, paddingVertical: Spacing.one },
  perkText: { flex: 1 },
  plans: { flexDirection: 'row', gap: Spacing.three },
  plan: {
    flex: 1,
    borderRadius: Radius.lg,
    padding: Spacing.four,
    alignItems: 'center',
  },
  badge: {
    position: 'absolute',
    top: -10,
    paddingHorizontal: Spacing.two,
    paddingVertical: 2,
    borderRadius: Radius.pill,
  },
  devBox: {
    marginTop: Spacing.five,
    padding: Spacing.three,
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderStyle: 'dashed',
  },
});
