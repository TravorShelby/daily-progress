import { StyleSheet, View } from 'react-native';
import Svg, { Rect } from 'react-native-svg';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { addDays, diffDays, eachDay, parseKey, startOfWeek } from '@/core/date';
import type { DailyLog } from '@/core/models';
import { useTheme } from '@/hooks/use-theme';

const LEVEL_COLORS = ['#DCFCE7', '#86EFAC', '#34D399', '#16A34A', '#166534'];

function scoreToLevel(score: number): number {
  if (score <= 0) return -1;
  if (score <= 30) return 1;
  if (score <= 60) return 2;
  if (score <= 85) return 3;
  return 4;
}

/** GitHub 式贡献热力图:每个格子 = 一天,颜色按进步分深浅。最契合「每天都有进步」。 */
export function Heatmap({
  logsByDate,
  today,
  weeks = 15,
  cell = 13,
  gap = 3,
}: {
  logsByDate: Map<string, DailyLog>;
  today: string;
  weeks?: number;
  cell?: number;
  gap?: number;
}) {
  const theme = useTheme();
  const start = startOfWeek(addDays(today, -(weeks - 1) * 7));
  const days = eachDay(start, today);
  const width = weeks * (cell + gap);
  const height = 7 * (cell + gap);

  return (
    <View>
      <Svg width={width} height={height}>
        {days.map((day) => {
          const col = Math.floor(diffDays(day, start) / 7);
          const row = (parseKey(day).getDay() + 6) % 7; // 周一=0
          const score = logsByDate.get(day)?.score ?? 0;
          const level = scoreToLevel(score);
          return (
            <Rect
              key={day}
              x={col * (cell + gap)}
              y={row * (cell + gap)}
              width={cell}
              height={cell}
              rx={3}
              fill={level < 0 ? theme.backgroundElement : LEVEL_COLORS[level]}
            />
          );
        })}
      </Svg>
      <View style={styles.legend}>
        <ThemedText type="small" themeColor="muted">
          少
        </ThemedText>
        {[theme.backgroundElement, ...LEVEL_COLORS.slice(1)].map((c, i) => (
          <View key={i} style={[styles.legendCell, { backgroundColor: c }]} />
        ))}
        <ThemedText type="small" themeColor="muted">
          多
        </ThemedText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  legend: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    marginTop: Spacing.two,
    alignSelf: 'flex-end',
  },
  legendCell: { width: 11, height: 11, borderRadius: 3 },
});
