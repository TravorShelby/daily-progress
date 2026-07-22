import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { TrendChart } from '@/components/charts/trend-chart';
import { Screen } from '@/components/screen';
import { StatCard } from '@/components/stat-card';
import { ThemedText } from '@/components/themed-text';
import { Card } from '@/components/ui/card';
import { Brand, Radius, Spacing } from '@/constants/theme';
import type { ReviewResult } from '@/core/analyzer';
import { eachDay, startOfMonth, startOfWeek } from '@/core/date';
import { networkInsights } from '@/core/graph';
import { categoryOf } from '@/core/models';
import { useTheme } from '@/hooks/use-theme';
import { useApp } from '@/store/app-context';

type Period = 'week' | 'month';

function Segmented({ value, onChange }: { value: Period; onChange: (p: Period) => void }) {
  const theme = useTheme();
  const options: { key: Period; label: string }[] = [
    { key: 'week', label: '本周' },
    { key: 'month', label: '本月' },
  ];
  return (
    <View style={[styles.segment, { backgroundColor: theme.backgroundElement }]}>
      {options.map((o) => {
        const active = o.key === value;
        return (
          <Pressable
            key={o.key}
            onPress={() => onChange(o.key)}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            style={[styles.segmentItem, active && { backgroundColor: theme.card }]}
          >
            <ThemedText
              type="smallBold"
              style={{ color: active ? Brand.primary : theme.textSecondary }}
            >
              {o.label}
            </ThemedText>
          </Pressable>
        );
      })}
    </View>
  );
}

export default function ReviewScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { entries, themes, dailyLogs, logsByDate, today, review, isPro } = useApp();
  const [period, setPeriod] = useState<Period>('week');
  const [result, setResult] = useState<ReviewResult | null>(null);
  const [loading, setLoading] = useState(false);

  const start = period === 'week' ? startOfWeek(today) : startOfMonth(today);
  const periodCN = period === 'week' ? '周' : '月';

  // 本周期的「成长网络」:新冒出的主题、最活跃、最紧密联系(确定性,离线可用)
  // 上下界都限定(与 AI 回顾 review() 的 >= start && <= today 口径一致,防未来日期记录混入)
  const network = useMemo(
    () => networkInsights(entries.filter((e) => e.date >= start && e.date <= today), themes, start),
    [entries, themes, start, today],
  );
  const hasNetwork = network.newThemes.length > 0 || !!network.topTheme || !!network.topLink;
  const trendData = eachDay(start, today).map((d) => ({
    date: d,
    score: logsByDate.get(d)?.score ?? 0,
  }));
  const periodLogs = dailyLogs.filter((l) => l.date >= start && l.date <= today);
  const activeDays = periodLogs.length;
  const totalPoints = periodLogs.reduce((s, l) => s + l.pointCount, 0);
  const avg = activeDays ? Math.round(periodLogs.reduce((s, l) => s + l.score, 0) / activeDays) : 0;

  useEffect(() => {
    // 深度报告是会员功能:非会员不调用 AI(省成本),渲染锁定 CTA。
    if (!isPro) {
      setResult(null);
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    review(period)
      .then((r) => alive && setResult(r))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [period, review, isPro]);

  if (entries.length === 0) {
    return (
      <Screen>
        <ThemedText type="subtitle">回顾</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          每周、每月,看看自己已经走了多远。
        </ThemedText>
        <View style={styles.empty}>
          <Ionicons name="trending-up-outline" size={44} color={theme.muted} />
          <ThemedText type="small" themeColor="muted" style={styles.emptyText}>
            积累一些记录后,这里会生成你的成长报告。
          </ThemedText>
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      <ThemedText type="subtitle">回顾</ThemedText>
      <View style={styles.segmentWrap}>
        <Segmented value={period} onChange={setPeriod} />
      </View>

      <View style={styles.stats}>
        <StatCard value={activeDays} label="记录天数" color={Brand.primary} />
        <StatCard value={totalPoints} label="进步总数" color={Brand.primary} />
        <StatCard value={avg} label="平均分" color={Brand.accent} />
      </View>

      <Card style={styles.card}>
        <ThemedText type="smallBold">进步分趋势</ThemedText>
        <View style={styles.trendWrap}>
          <TrendChart data={trendData} />
        </View>
      </Card>

      {hasNetwork ? (
        <Card style={styles.networkCard}>
          <View style={styles.networkHead}>
            <ThemedText type="smallBold">本{periodCN}的成长网络</ThemedText>
            <ThemedText type="small" themeColor="muted">
              {network.themeCount} 个主题 · {network.linkCount} 条联系
            </ThemedText>
          </View>

          {network.newThemes.length > 0 ? (
            <View style={styles.networkBlock}>
              <ThemedText type="small" themeColor="textSecondary">
                🌱 本{periodCN}新长出的主题
              </ThemedText>
              <View style={styles.themeChips}>
                {network.newThemes.map((t) => {
                  const cat = categoryOf(t.category);
                  return (
                    <Pressable
                      key={t.id}
                      onPress={() => router.push(`/theme/${t.id}`)}
                      accessibilityRole="button"
                      style={[styles.themeChip, { backgroundColor: theme.backgroundElement }]}
                    >
                      <View style={[styles.chipDot, { backgroundColor: cat.color }]} />
                      <ThemedText type="small">
                        {cat.emoji} {t.canonicalName}
                      </ThemedText>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}

          {network.topTheme ? (
            <Pressable
              onPress={() => router.push(`/theme/${network.topTheme!.id}`)}
              accessibilityRole="button"
              style={styles.networkRow}
            >
              <Ionicons name="star" size={15} color={Brand.accent} />
              <ThemedText type="small" style={styles.flex1}>
                最常出现:{network.topTheme.label}(×{network.topTheme.weight})
              </ThemedText>
              <Ionicons name="chevron-forward" size={15} color={theme.muted} />
            </Pressable>
          ) : null}

          {network.topLink ? (
            <Pressable
              onPress={() => router.push(`/theme/${network.topLink!.aId}`)}
              accessibilityRole="button"
              style={styles.networkRow}
            >
              <Ionicons name="git-compare-outline" size={15} color={Brand.primary} />
              <ThemedText type="small" style={styles.flex1}>
                {network.topLink.aLabel} × {network.topLink.bLabel} 最常结伴(
                {network.topLink.weight} 次同行)
              </ThemedText>
              <Ionicons name="chevron-forward" size={15} color={theme.muted} />
            </Pressable>
          ) : null}
        </Card>
      ) : null}

      {!isPro ? (
        <Pressable onPress={() => router.push('/paywall')} accessibilityRole="button">
          <Card style={styles.lockedCard}>
            <Ionicons name="lock-closed" size={22} color={Brand.primary} />
            <ThemedText type="smallBold" style={{ marginTop: Spacing.two }}>
              深度{periodCN}报告是会员功能
            </ThemedText>
            <ThemedText
              type="small"
              themeColor="textSecondary"
              style={{ textAlign: 'center', marginTop: Spacing.one }}
            >
              升级会员,让 AI 在更长的时间尺度里,讲清你在怎样变好。
            </ThemedText>
            <View style={[styles.upsellPill, { backgroundColor: Brand.primary }]}>
              <ThemedText type="small" style={{ color: '#FFFFFF' }}>
                了解会员
              </ThemedText>
            </View>
          </Card>
        </Pressable>
      ) : (
        <Card style={styles.reportCard}>
          {loading ? (
            <View style={styles.loading}>
            <ActivityIndicator color={Brand.primary} />
            <ThemedText type="small" themeColor="textSecondary">
              正在生成回顾…
            </ThemedText>
          </View>
        ) : result ? (
          <>
            <ThemedText type="default" style={styles.reportTitle}>
              {result.title}
            </ThemedText>
            <ThemedText style={styles.narrative}>{result.narrative}</ThemedText>

            {result.highlights.length > 0 ? (
              <View style={styles.highlights}>
                <ThemedText type="smallBold" themeColor="textSecondary">
                  本{period === 'week' ? '周' : '月'}高光
                </ThemedText>
                {result.highlights.map((h, i) => (
                  <View key={i} style={styles.highlightRow}>
                    <Ionicons name="sparkles" size={15} color={Brand.accent} />
                    <ThemedText type="small" style={styles.flex1}>
                      {h}
                    </ThemedText>
                  </View>
                ))}
              </View>
            ) : null}

              <View style={[styles.suggestion, { backgroundColor: Brand.primaryLight }]}>
                <Ionicons name="leaf-outline" size={16} color={Brand.primaryDark} />
                <ThemedText type="small" style={[styles.flex1, { color: Brand.primaryDark }]}>
                  {result.suggestion}
                </ThemedText>
              </View>
            </>
          ) : null}
        </Card>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  empty: { alignItems: 'center', gap: Spacing.three, marginTop: Spacing.six },
  emptyText: { textAlign: 'center', maxWidth: 260 },
  segmentWrap: { marginTop: Spacing.three },
  segment: { flexDirection: 'row', borderRadius: Radius.md, padding: 4, gap: 4 },
  segmentItem: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: Radius.sm },
  stats: { flexDirection: 'row', gap: Spacing.two, marginTop: Spacing.three },
  card: { marginTop: Spacing.three, gap: Spacing.two },
  trendWrap: { marginTop: Spacing.two },
  networkCard: { marginTop: Spacing.three, gap: Spacing.three },
  networkHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  networkBlock: { gap: Spacing.two },
  networkRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  themeChips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  themeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
    borderRadius: Radius.pill,
  },
  chipDot: { width: 8, height: 8, borderRadius: 4 },
  reportCard: { marginTop: Spacing.three, gap: Spacing.three },
  lockedCard: { marginTop: Spacing.three, alignItems: 'center', paddingVertical: Spacing.four },
  upsellPill: {
    marginTop: Spacing.three,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.two,
    borderRadius: Radius.pill,
  },
  loading: { alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.four },
  reportTitle: { fontWeight: '700', fontSize: 18 },
  narrative: { lineHeight: 26 },
  highlights: { gap: Spacing.two },
  highlightRow: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.two },
  flex1: { flex: 1 },
  suggestion: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: Radius.md,
  },
});
