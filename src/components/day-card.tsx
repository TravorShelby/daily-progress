import { Ionicons } from '@expo/vector-icons';
import { format } from 'date-fns';
import { zhCN } from 'date-fns/locale';
import { Pressable, StyleSheet, View } from 'react-native';

import { ProgressPointRow } from '@/components/progress-point-row';
import { ThemedText } from '@/components/themed-text';
import { Card } from '@/components/ui/card';
import { Brand, Radius, Spacing } from '@/constants/theme';
import { parseKey } from '@/core/date';
import type { DailyLog } from '@/core/models';
import { scoreBand } from '@/core/scoring';
import { useTheme } from '@/hooks/use-theme';

const BAND_COLOR: Record<string, string> = {
  spark: '#9AA5A0',
  good: '#34D399',
  great: '#16A34A',
  shine: '#15803D',
};

export function ScorePill({ score }: { score: number }) {
  const color = BAND_COLOR[scoreBand(score)];
  return (
    <View style={[styles.pill, { backgroundColor: color + '22' }]}>
      <Ionicons name="leaf" size={12} color={color} />
      <ThemedText type="smallBold" style={{ color }}>
        {score}
      </ThemedText>
    </View>
  );
}

export function DayCard({ log, onPress }: { log: DailyLog; onPress?: () => void }) {
  const theme = useTheme();
  const points = log.entries.flatMap((e) => e.progressPoints);
  const dateLabel = format(parseKey(log.date), 'M月d日 EEEE', { locale: zhCN });

  return (
    <Pressable onPress={onPress} accessibilityRole={onPress ? 'button' : undefined}>
      <Card style={styles.card}>
        <View style={styles.header}>
          <ThemedText type="smallBold">{dateLabel}</ThemedText>
          <ScorePill score={log.score} />
        </View>
        <View style={styles.points}>
          {points.map((p) => (
            <ProgressPointRow key={p.id} point={p} />
          ))}
        </View>
        {onPress ? (
          <View style={styles.footer}>
            <ThemedText type="small" themeColor="muted">
              查看 / 编辑
            </ThemedText>
            <Ionicons name="chevron-forward" size={14} color={theme.muted} />
          </View>
        ) : null}
      </Card>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { gap: Spacing.three },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  points: { gap: Spacing.three },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: Spacing.two,
    paddingVertical: 3,
    borderRadius: Radius.pill,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 2,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'transparent',
    paddingTop: Spacing.one,
  },
});
