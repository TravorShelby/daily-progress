import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Brand, Radius, Spacing } from '@/constants/theme';

export function StreakChip({ current }: { current: number }) {
  const active = current > 0;
  const label = active ? `连续 ${current} 天` : '开始你的第一天';
  return (
    <View style={[styles.chip, { backgroundColor: Brand.primaryLight }]}>
      <Ionicons name={active ? 'flame' : 'flame-outline'} size={15} color={Brand.accent} />
      <ThemedText type="smallBold" style={{ color: Brand.primaryDark }}>
        {label}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    alignSelf: 'flex-start',
    paddingHorizontal: Spacing.three,
    paddingVertical: 6,
    borderRadius: Radius.pill,
  },
});
