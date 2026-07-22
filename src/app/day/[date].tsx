import { Ionicons } from '@expo/vector-icons';
import { format } from 'date-fns';
import { zhCN } from 'date-fns/locale';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { ProgressPointRow } from '@/components/progress-point-row';
import { ScoreRing } from '@/components/score-ring';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { Card } from '@/components/ui/card';
import { Brand, Radius, Spacing } from '@/constants/theme';
import { parseKey } from '@/core/date';
import { scorePoints } from '@/core/scoring';
import { confirm } from '@/services/dialog';
import { useTheme } from '@/hooks/use-theme';
import { useApp } from '@/store/app-context';

export default function DayDetailScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { date } = useLocalSearchParams<{ date: string }>();
  const { entries, deleteEntry } = useApp();

  const dayEntries = entries.filter((e) => e.date === date);
  const title = date ? format(parseKey(date), 'M月d日 EEEE', { locale: zhCN }) : '';
  const allPoints = dayEntries.flatMap((e) => e.progressPoints);
  const dayScore = scorePoints(allPoints);
  const encouragement = dayEntries[dayEntries.length - 1]?.analysis.encouragement;

  async function onDelete(id: string) {
    const ok = await confirm('删除这条记录?', { confirmLabel: '删除', destructive: true });
    if (!ok) return;
    await deleteEntry(id);
    if (dayEntries.length <= 1) router.back();
  }

  return (
    <Screen>
      <Pressable
        onPress={() => router.back()}
        accessibilityRole="button"
        accessibilityLabel="返回"
        hitSlop={10}
        style={styles.back}
      >
        <Ionicons name="chevron-back" size={22} color={theme.text} />
        <ThemedText type="smallBold">时间线</ThemedText>
      </Pressable>

      <ThemedText type="subtitle" style={styles.title}>
        {title}
      </ThemedText>

      {dayEntries.length === 0 ? (
        <ThemedText type="small" themeColor="muted" style={styles.empty}>
          这一天还没有记录。
        </ThemedText>
      ) : (
        <>
          <Card style={styles.summary}>
            <ScoreRing score={dayScore} size={104} label="当日进步分" />
            {encouragement ? (
              <View style={[styles.encourage, { backgroundColor: Brand.primaryLight }]}>
                <ThemedText style={styles.encourageText}>{encouragement}</ThemedText>
              </View>
            ) : null}
          </Card>

          {dayEntries.map((e) => (
            <Card key={e.id} style={styles.entry}>
              <View style={styles.entryHeader}>
                <View style={[styles.sourceTag, { backgroundColor: theme.backgroundElement }]}>
                  <Ionicons
                    name={e.source === 'guided' ? 'chatbubbles-outline' : 'create-outline'}
                    size={12}
                    color={theme.textSecondary}
                  />
                  <ThemedText type="small" themeColor="textSecondary">
                    {e.source === 'guided' ? '引导记录' : '自由记录'}
                  </ThemedText>
                </View>
                <Pressable
                  onPress={() => onDelete(e.id)}
                  accessibilityRole="button"
                  accessibilityLabel="删除"
                  hitSlop={10}
                >
                  <Ionicons name="trash-outline" size={18} color={theme.danger} />
                </Pressable>
              </View>
              {e.rawText ? (
                <ThemedText type="small" themeColor="textSecondary" style={styles.raw}>
                  「{e.rawText}」
                </ThemedText>
              ) : null}
              <View style={styles.points}>
                {e.progressPoints.map((p) => (
                  <ProgressPointRow key={p.id} point={p} />
                ))}
              </View>
            </Card>
          ))}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  back: { flexDirection: 'row', alignItems: 'center', gap: 2, marginBottom: Spacing.two },
  title: { marginBottom: Spacing.three },
  empty: { marginTop: Spacing.four },
  summary: { alignItems: 'center', gap: Spacing.three },
  encourage: { padding: Spacing.three, borderRadius: Radius.md, alignSelf: 'stretch' },
  encourageText: { color: Brand.primaryDark, fontWeight: '600', textAlign: 'center' },
  entry: { marginTop: Spacing.three, gap: Spacing.three },
  entryHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sourceTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: Spacing.two,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  raw: { fontStyle: 'italic' },
  points: { gap: Spacing.three },
});
