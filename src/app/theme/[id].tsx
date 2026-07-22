import { Ionicons } from '@expo/vector-icons';
import { format } from 'date-fns';
import { zhCN } from 'date-fns/locale';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ProgressPointRow } from '@/components/progress-point-row';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Brand, Radius, Spacing } from '@/constants/theme';
import { parseKey } from '@/core/date';
import { buildGraph, resolverFromThemes } from '@/core/graph';
import { coOccurrencesOf, findEdgeInsight, staleInsight } from '@/core/insights';
import { categoryOf } from '@/core/models';
import { progressForTheme, summarizeThemeChange } from '@/core/themes';
import { useTheme } from '@/hooks/use-theme';
import { useApp } from '@/store/app-context';

function mdLabel(date: string): string {
  return date ? format(parseKey(date), 'M月d日', { locale: zhCN }) : '';
}

export default function ThemeDetailScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { entries, themes, today, edgeInsights, usingAI, explainConnection, isPro } = useApp();

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [errorId, setErrorId] = useState<string | null>(null);

  const current = useMemo(() => themes.find((t) => t.id === id) ?? null, [themes, id]);

  const resolver = useMemo(() => resolverFromThemes(themes), [themes]);
  const graph = useMemo(() => buildGraph(entries, resolver), [entries, resolver]);

  // 关联主题(共现边,已按权重降序);映射回规范名。
  const connections = useMemo(() => {
    if (!current) return [];
    return graph.edges
      .filter((e) => e.source === current.id || e.target === current.id)
      .map((e) => {
        const tid = e.source === current.id ? e.target : e.source;
        return { id: tid, label: graph.nodes.find((n) => n.id === tid)?.label ?? tid, weight: e.weight };
      });
  }, [graph, current]);

  const related = useMemo(() => (current ? progressForTheme(entries, current) : []), [entries, current]);

  async function onExplain(otherId: string) {
    if (!current) return;
    if (!isPro) {
      router.push('/paywall'); // 连接解读是会员功能
      return;
    }
    setLoadingId(otherId);
    setErrorId(null);
    try {
      await explainConnection(current.id, otherId);
    } catch {
      setErrorId(otherId);
    } finally {
      setLoadingId(null);
    }
  }

  const back = (
    <Pressable
      onPress={() => router.back()}
      accessibilityRole="button"
      accessibilityLabel="返回"
      hitSlop={10}
      style={styles.back}
    >
      <Ionicons name="chevron-back" size={22} color={theme.text} />
      <ThemedText type="smallBold">星图</ThemedText>
    </Pressable>
  );

  if (!current) {
    return (
      <Screen>
        {back}
        <ThemedText type="small" themeColor="muted" style={styles.empty}>
          找不到这个主题 —— 它可能已被合并或还没有记录。
        </ThemedText>
      </Screen>
    );
  }

  const cat = categoryOf(current.category);
  const extraAliases = current.aliases.filter((a) => a !== current.canonicalName);
  const span =
    current.firstDate && current.lastDate && current.firstDate !== current.lastDate
      ? `${mdLabel(current.firstDate)} ~ ${mdLabel(current.lastDate)}`
      : mdLabel(current.lastDate);

  return (
    <Screen>
      {back}

      <View style={styles.titleRow}>
        <View style={[styles.dot, { backgroundColor: cat.color }]} />
        <ThemedText type="subtitle">
          {cat.emoji} {current.canonicalName}
        </ThemedText>
      </View>

      <Card style={styles.statCard}>
        <ThemedText type="small" themeColor="textSecondary">
          {cat.label} · 出现 {current.count} 次 · 坚持 {current.days} 天
          {span ? ` · ${span}` : ''}
        </ThemedText>
        {extraAliases.length > 0 ? (
          <ThemedText type="small" themeColor="muted">
            包含:{extraAliases.join(' · ')}
          </ThemedText>
        ) : null}
        <View style={[styles.change, { backgroundColor: Brand.primaryLight }]}>
          <ThemedText style={styles.changeText}>{summarizeThemeChange(current, today)}</ThemedText>
        </View>
      </Card>

      {connections.length > 0 ? (
        <Card style={styles.section}>
          <ThemedText type="smallBold" themeColor="textSecondary">
            常与这些主题一起出现
          </ThemedText>
          <ThemedText type="small" themeColor="muted">
            点开看看,它们为什么常常结伴出现。
          </ThemedText>
          {connections.map((c) => {
            const open = expandedId === c.id;
            const insight = findEdgeInsight(edgeInsights, current.id, c.id);
            // 判过时用 coOccurrencesOf 长度(与落库 basis 同源),而非 graph 边权重 c.weight
            const other = themes.find((t) => t.id === c.id);
            const coCount = other ? coOccurrencesOf(entries, current, other).length : c.weight;
            const stale = insight ? staleInsight(insight, coCount) : false;
            return (
              <View key={c.id} style={styles.connItem}>
                <Pressable
                  onPress={() => setExpandedId(open ? null : c.id)}
                  accessibilityRole="button"
                  style={styles.connRow}
                >
                  <Ionicons
                    name={open ? 'chevron-down' : 'chevron-forward'}
                    size={16}
                    color={theme.muted}
                  />
                  <ThemedText type="small" style={styles.flex1}>
                    {c.label}
                  </ThemedText>
                  <ThemedText type="small" themeColor="muted">
                    ×{c.weight} 次同行
                  </ThemedText>
                </Pressable>

                {open ? (
                  <View style={styles.connBody}>
                    {insight ? (
                      <View style={[styles.change, { backgroundColor: Brand.primaryLight }]}>
                        <ThemedText style={styles.changeText}>{insight.text}</ThemedText>
                      </View>
                    ) : (
                      <Button
                        label={
                          !isPro
                            ? '解读这条联系(会员)'
                            : loadingId === c.id
                              ? '解读中…'
                              : '解读这条联系'
                        }
                        icon={isPro ? 'sparkles-outline' : 'lock-closed'}
                        variant="secondary"
                        loading={loadingId === c.id}
                        onPress={() => onExplain(c.id)}
                      />
                    )}
                    {errorId === c.id ? (
                      <ThemedText type="small" themeColor="muted">
                        解读没成功,稍后再试试。
                      </ThemedText>
                    ) : null}
                    {insight && stale && usingAI ? (
                      <Button
                        label={loadingId === c.id ? '重新解读中…' : '共现变多了,重新解读'}
                        variant="ghost"
                        loading={loadingId === c.id}
                        onPress={() => onExplain(c.id)}
                      />
                    ) : null}
                    <Pressable
                      onPress={() => router.push(`/theme/${c.id}`)}
                      accessibilityRole="button"
                      hitSlop={6}
                      style={styles.gotoLink}
                    >
                      <ThemedText type="small" style={styles.gotoText}>
                        查看「{c.label}」
                      </ThemedText>
                      <Ionicons name="arrow-forward" size={14} color={Brand.primary} />
                    </Pressable>
                  </View>
                ) : null}
              </View>
            );
          })}
        </Card>
      ) : null}

      <ThemedText type="smallBold" themeColor="textSecondary" style={styles.relatedHead}>
        相关记录 · 最近在前
      </ThemedText>
      {related.map((r, i) => (
        <Pressable
          key={`${r.entryId}-${r.point.id}-${i}`}
          onPress={() => router.push(`/day/${r.date}`)}
          accessibilityRole="button"
        >
          <Card style={styles.recordCard}>
            <ThemedText type="small" themeColor="muted">
              {mdLabel(r.date)}
            </ThemedText>
            <ProgressPointRow point={r.point} />
          </Card>
        </Pressable>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  back: { flexDirection: 'row', alignItems: 'center', gap: 2, marginBottom: Spacing.two },
  empty: { marginTop: Spacing.four },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, marginBottom: Spacing.three },
  dot: { width: 12, height: 12, borderRadius: 6 },
  statCard: { gap: Spacing.two },
  change: { padding: Spacing.three, borderRadius: Radius.md, marginTop: Spacing.one },
  changeText: { color: Brand.primaryDark, fontWeight: '600' },
  section: { marginTop: Spacing.three, gap: Spacing.two },
  flex1: { flex: 1 },
  connItem: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#00000012' },
  connRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.two,
  },
  connBody: { gap: Spacing.two, paddingBottom: Spacing.two },
  gotoLink: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: Spacing.one },
  gotoText: { color: Brand.primary, fontWeight: '600' },
  relatedHead: { marginTop: Spacing.four, marginBottom: Spacing.two },
  recordCard: { gap: Spacing.two, marginBottom: Spacing.three },
});
