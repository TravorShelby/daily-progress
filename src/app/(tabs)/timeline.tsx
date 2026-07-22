import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { CategoryBars } from '@/components/charts/category-bars';
import { Heatmap } from '@/components/charts/heatmap';
import { DayCard } from '@/components/day-card';
import { Screen } from '@/components/screen';
import { StatCard } from '@/components/stat-card';
import { ThemedText } from '@/components/themed-text';
import { Card } from '@/components/ui/card';
import { Brand, Spacing } from '@/constants/theme';
import { categoryTotals } from '@/core/aggregate';
import { useTheme } from '@/hooks/use-theme';
import { useApp } from '@/store/app-context';

export default function TimelineScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { entries, dailyLogs, logsByDate, today, streak } = useApp();

  if (entries.length === 0) {
    return (
      <Screen>
        <ThemedText type="subtitle">时间线</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          你走过的每一天,都会在这里留下脚印。
        </ThemedText>
        <View style={styles.empty}>
          <Ionicons name="footsteps-outline" size={44} color={theme.muted} />
          <ThemedText type="small" themeColor="muted" style={styles.emptyText}>
            还没有记录。回到「今天」,写下第一笔进步吧。
          </ThemedText>
        </View>
      </Screen>
    );
  }

  const totalPoints = dailyLogs.reduce((s, l) => s + l.pointCount, 0);
  const reversed = [...dailyLogs].reverse();

  return (
    <Screen>
      <ThemedText type="subtitle">时间线</ThemedText>

      <View style={styles.stats}>
        <StatCard value={dailyLogs.length} label="记录天数" color={Brand.primary} />
        <StatCard value={totalPoints} label="进步总数" color={Brand.primary} />
        <StatCard value={streak.longest} label="最长连续" color={Brand.accent} />
      </View>

      <Card style={styles.card}>
        <ThemedText type="smallBold">进步热力图</ThemedText>
        <ThemedText type="small" themeColor="muted">
          每一格是一天 · 颜色越深进步越多
        </ThemedText>
        <View style={styles.heatmapWrap}>
          <Heatmap logsByDate={logsByDate} today={today} />
        </View>
      </Card>

      <Card style={styles.card}>
        <ThemedText type="smallBold">进步分布</ThemedText>
        <View style={styles.barsWrap}>
          <CategoryBars totals={categoryTotals(entries)} />
        </View>
      </Card>

      <ThemedText type="smallBold" themeColor="textSecondary" style={styles.footprintTitle}>
        足迹
      </ThemedText>
      <View style={styles.days}>
        {reversed.map((log) => (
          <DayCard key={log.date} log={log} onPress={() => router.push(`/day/${log.date}`)} />
        ))}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  empty: { alignItems: 'center', gap: Spacing.three, marginTop: Spacing.six },
  emptyText: { textAlign: 'center', maxWidth: 260 },
  stats: { flexDirection: 'row', gap: Spacing.two, marginTop: Spacing.four },
  card: { marginTop: Spacing.three, gap: Spacing.two },
  heatmapWrap: { marginTop: Spacing.two, alignItems: 'center' },
  barsWrap: { marginTop: Spacing.two },
  footprintTitle: { marginTop: Spacing.five, marginBottom: Spacing.one },
  days: { gap: Spacing.three },
});
