import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { CATEGORIES, type CategoryKey } from '@/core/models';
import { useTheme } from '@/hooks/use-theme';

/** 各分类进步占比横向条形图。纯 View 实现,跨平台稳。 */
export function CategoryBars({ totals }: { totals: Record<CategoryKey, number> }) {
  const theme = useTheme();
  const items = CATEGORIES.map((c) => ({ ...c, count: totals[c.key] }))
    .filter((c) => c.count > 0)
    .sort((a, b) => b.count - a.count);
  const max = Math.max(1, ...items.map((i) => i.count));

  if (items.length === 0) return null;

  return (
    <View style={styles.wrap}>
      {items.map((item) => (
        <View key={item.key} style={styles.row}>
          <ThemedText style={styles.emoji}>{item.emoji}</ThemedText>
          <View style={styles.barWrap}>
            <View style={styles.header}>
              <ThemedText type="small" style={styles.label}>
                {item.label}
              </ThemedText>
              <ThemedText type="small" themeColor="muted">
                {item.count}
              </ThemedText>
            </View>
            <View style={[styles.track, { backgroundColor: theme.backgroundElement }]}>
              <View
                style={[
                  styles.fill,
                  { width: `${(item.count / max) * 100}%`, backgroundColor: item.color },
                ]}
              />
            </View>
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing.three },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  emoji: { fontSize: 20, width: 24, textAlign: 'center' },
  barWrap: { flex: 1, gap: 4 },
  header: { flexDirection: 'row', justifyContent: 'space-between' },
  label: { fontWeight: '600' },
  track: { height: 8, borderRadius: Radius.pill, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: Radius.pill },
});
