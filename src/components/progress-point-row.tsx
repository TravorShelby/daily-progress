import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { categoryOf, type CategoryKey, type Magnitude } from '@/core/models';
import { useTheme } from '@/hooks/use-theme';

type PointLike = {
  text: string;
  category: CategoryKey;
  magnitude: Magnitude;
  tags: string[];
};

function MagnitudeDots({ magnitude, color }: { magnitude: number; color: string }) {
  const theme = useTheme();
  return (
    <View style={styles.dots}>
      {[1, 2, 3].map((i) => (
        <View
          key={i}
          style={[styles.dot, { backgroundColor: i <= magnitude ? color : theme.border }]}
        />
      ))}
    </View>
  );
}

export function ProgressPointRow({ point }: { point: PointLike }) {
  const cat = categoryOf(point.category);
  return (
    <View style={styles.row}>
      <View style={[styles.badge, { backgroundColor: cat.color + '22' }]}>
        <ThemedText style={styles.emoji}>{cat.emoji}</ThemedText>
      </View>
      <View style={styles.body}>
        <ThemedText type="default">{point.text}</ThemedText>
        <View style={styles.meta}>
          <ThemedText type="small" style={{ color: cat.color, fontWeight: '600' }}>
            {cat.label}
          </ThemedText>
          <MagnitudeDots magnitude={point.magnitude} color={cat.color} />
          {point.tags.slice(0, 2).map((t) => (
            <ThemedText key={t} type="small" themeColor="muted">
              #{t}
            </ThemedText>
          ))}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: Spacing.three, alignItems: 'flex-start' },
  badge: {
    width: 40,
    height: 40,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emoji: { fontSize: 20, lineHeight: 24 },
  body: { flex: 1, gap: 4 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, flexWrap: 'wrap' },
  dots: { flexDirection: 'row', gap: 3, alignItems: 'center' },
  dot: { width: 6, height: 6, borderRadius: 3 },
});
