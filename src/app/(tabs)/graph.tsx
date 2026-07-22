import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { GrowthWeb } from '@/components/charts/growth-web';
import { Screen } from '@/components/screen';
import { StatCard } from '@/components/stat-card';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Brand, Radius, Spacing } from '@/constants/theme';
import { addDays } from '@/core/date';
import { buildGraph, graphStats, pruneGraph, resolverFromThemes } from '@/core/graph';
import { categoryOf, type CategoryKey, type Entry } from '@/core/models';
import { buildSampleEntries } from '@/core/sample-data';
import { useTheme } from '@/hooks/use-theme';
import { useApp } from '@/store/app-context';

const MAX_NODES = 40; // 星图最多展示的主题数,超出按权重裁剪
const EMPTY: Entry[] = []; // 稳定空引用,避免触发 memo 重算

// 时间窗口:应对「数据越来越多」的第一道闸 —— 默认只看选定时段的网
type Win = '1m' | '3m' | 'year' | 'all';
const WINDOWS: { key: Win; label: string }[] = [
  { key: '1m', label: '一月' },
  { key: '3m', label: '三月' },
  { key: 'year', label: '今年' },
  { key: 'all', label: '全部' },
];

/** 窗口起始日键(含);'all' 返回空串表示不过滤。 */
function windowStart(win: Win, today: string): string {
  if (win === '1m') return addDays(today, -29);
  if (win === '3m') return addDays(today, -89);
  if (win === 'year') return `${today.slice(0, 4)}-01-01`;
  return '';
}

function WindowTabs({
  value,
  onChange,
  isPro,
  onLocked,
}: {
  value: Win;
  onChange: (w: Win) => void;
  isPro: boolean;
  onLocked: () => void;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.segment, { backgroundColor: theme.backgroundElement }]}>
      {WINDOWS.map((o) => {
        const active = o.key === value;
        const locked = !isPro && o.key !== '1m'; // 免费只放近 30 天('1m'),更长时段要会员
        return (
          <Pressable
            key={o.key}
            onPress={() => (locked ? onLocked() : onChange(o.key))}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            style={[styles.segmentItem, active && { backgroundColor: theme.card }]}
          >
            <View style={styles.segmentLabel}>
              <ThemedText
                type="smallBold"
                style={{ color: active ? Brand.primary : theme.textSecondary }}
              >
                {o.label}
              </ThemedText>
              {locked ? (
                <Ionicons name="lock-closed" size={11} color={theme.textSecondary} />
              ) : null}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

export default function GraphScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { entries, today, themes, usingAI, unthemedCount, refineThemes, isPro } = useApp();
  const [preview, setPreview] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [win, setWin] = useState<Win>('all');
  const [refining, setRefining] = useState(false);
  const [refineMsg, setRefineMsg] = useState<string | null>(null);

  async function onRefine() {
    setRefining(true);
    setRefineMsg(null);
    try {
      const n = await refineThemes();
      setRefineMsg(n > 0 ? `已把 ${n} 个新词并入已有主题` : '暂时没有可归并的新词');
    } catch {
      setRefineMsg('精炼失败了,请稍后再试');
    } finally {
      setRefining(false);
    }
  }

  // 有真实记录就用真实的;否则在用户主动「预览」时用示例数据(memo 化,避免重算)
  const sample = useMemo(() => (preview ? buildSampleEntries() : EMPTY), [preview]);
  const sourceEntries = entries.length > 0 ? entries : sample;
  const isPreview = entries.length === 0 && preview;

  // 非会员强制近 30 天,无论 win state(防止免费默认看到全量)
  const effWin: Win = isPro ? win : '1m';
  // 按时间窗口过滤后再建图
  const start = windowStart(effWin, today);
  const windowed = useMemo(
    () => (start ? sourceEntries.filter((e) => e.date >= start) : sourceEntries),
    [sourceEntries, start],
  );

  // 标签→主题解析器:把同义词/变体合并成同一个星点(详见 core/graph.ts resolverFromThemes)。
  // 示例数据(未落库主题)时退回静态同义词表的规范名,仍能合并显示。
  const resolver = useMemo(() => resolverFromThemes(themes), [themes]);

  const full = useMemo(() => buildGraph(windowed, resolver), [windowed, resolver]);
  const graph = useMemo(() => pruneGraph(full, MAX_NODES), [full]);
  const stats = useMemo(() => graphStats(full), [full]);
  // id → 展示名(节点键可能是 themeId,显示要用规范名)
  const labelById = useMemo(() => new Map(full.nodes.map((n) => [n.id, n.label])), [full]);
  const labelOf = (id: string) => labelById.get(id) ?? id;

  // 切换窗口后,清掉可能已不在网中的选中项
  useEffect(() => {
    setSelectedId(null);
  }, [effWin]);

  const legend = useMemo(() => {
    const seen = new Set<CategoryKey>();
    for (const n of graph.nodes) seen.add(n.category);
    return [...seen].map((k) => categoryOf(k));
  }, [graph]);

  const selected = useMemo(
    () => (selectedId ? graph.nodes.find((n) => n.id === selectedId) ?? null : null),
    [graph, selectedId],
  );

  // 选中主题的相邻主题(按共现强度排序),用于详情卡
  const connections = useMemo(() => {
    if (!selectedId) return [];
    return full.edges
      .filter((e) => e.source === selectedId || e.target === selectedId)
      .map((e) => ({ id: e.source === selectedId ? e.target : e.source, weight: e.weight }))
      .sort((a, b) => b.weight - a.weight);
  }, [full, selectedId]);

  const topLinks = useMemo(() => full.edges.slice(0, 4), [full]);

  // ── 空状态:完全没有数据时,邀请预览示例星图 ──────────────
  if (sourceEntries.length === 0) {
    return (
      <Screen>
        <ThemedText type="subtitle">成长星图</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          你的每个进步都不是孤岛 —— 它们会在这里连成一张网。
        </ThemedText>
        <View style={styles.empty}>
          <Ionicons name="git-network-outline" size={44} color={theme.muted} />
          <ThemedText type="small" themeColor="muted" style={styles.emptyText}>
            多记录几天,反复出现的主题会变成星点,彼此的联系会连成星图。
          </ThemedText>
          <Button
            label="看看示例星图"
            icon="sparkles-outline"
            variant="secondary"
            onPress={() => setPreview(true)}
            style={styles.previewBtn}
          />
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      <View style={styles.header}>
        <ThemedText type="subtitle">成长星图</ThemedText>
        {isPreview ? (
          <View style={[styles.badge, { backgroundColor: Brand.primaryLight }]}>
            <ThemedText type="small" style={{ color: Brand.primaryDark }}>
              示例数据
            </ThemedText>
          </View>
        ) : null}
      </View>
      <ThemedText type="small" themeColor="textSecondary">
        点击星点看它和谁一起成长,点空白处取消。
      </ThemedText>

      <View style={styles.segmentWrap}>
        <WindowTabs
          value={effWin}
          onChange={setWin}
          isPro={isPro}
          onLocked={() => router.push('/paywall')}
        />
      </View>

      {/* 有 AI 且积累了没归拢的新词 → 邀请「精炼主题」(无 key 不显示,离线表已尽力) */}
      {!isPreview && usingAI && entries.length > 0 && (unthemedCount > 0 || refineMsg) ? (
        <Card style={styles.refineCard}>
          <Ionicons name="sparkles-outline" size={16} color={Brand.primary} />
          <ThemedText type="small" style={styles.flex1}>
            {refineMsg ?? `有 ${unthemedCount} 个新词还没归拢到主题`}
          </ThemedText>
          <Button label="精炼主题" variant="secondary" onPress={onRefine} loading={refining} />
        </Card>
      ) : null}

      <View style={styles.stats}>
        <StatCard value={stats.themeCount} label="主题" color={Brand.primary} />
        <StatCard value={stats.linkCount} label="联系" color={Brand.accent} />
        <StatCard value={stats.topTheme?.label ?? '—'} label="最常出现" color={Brand.primary} />
      </View>

      <Card style={styles.webCard}>
        {graph.nodes.length > 0 ? (
          <GrowthWeb graph={graph} selectedId={selectedId} onSelect={setSelectedId} />
        ) : (
          <ThemedText type="small" themeColor="muted" style={styles.windowEmpty}>
            这段时间还没有记录的主题,换个时间范围看看。
          </ThemedText>
        )}
      </Card>

      {legend.length > 0 ? (
        <View style={styles.legend}>
          {legend.map((c) => (
            <View key={c.key} style={styles.legendItem}>
              <View style={[styles.dot, { backgroundColor: c.color }]} />
              <ThemedText type="small" themeColor="textSecondary">
                {c.label}
              </ThemedText>
            </View>
          ))}
        </View>
      ) : null}

      {/* 选中某主题 → 详情卡;否则展示最紧密的联系 */}
      {selected ? (
        <Card style={styles.detailCard}>
          <View style={styles.detailHead}>
            <View style={[styles.dot, { backgroundColor: categoryOf(selected.category).color }]} />
            <ThemedText type="default" style={styles.detailTitle}>
              {selected.label}
            </ThemedText>
            <Pressable onPress={() => setSelectedId(null)} hitSlop={8}>
              <Ionicons name="close-circle" size={20} color={theme.muted} />
            </Pressable>
          </View>
          <ThemedText type="small" themeColor="textSecondary">
            {categoryOf(selected.category).label} · 出现 {selected.weight} 次 · 坚持{' '}
            {selected.days} 天
          </ThemedText>
          {selected.aliases && selected.aliases.filter((a) => a !== selected.label).length > 0 ? (
            <ThemedText type="small" themeColor="muted">
              包含:{selected.aliases.filter((a) => a !== selected.label).join(' · ')}
            </ThemedText>
          ) : null}
          {connections.length > 0 ? (
            <View style={styles.connWrap}>
              <ThemedText type="smallBold" themeColor="textSecondary">
                常与这些主题一起出现
              </ThemedText>
              <View style={styles.chips}>
                {connections.map((c) => (
                  <Pressable
                    key={c.id}
                    onPress={() => setSelectedId(c.id)}
                    style={[styles.chip, { backgroundColor: theme.backgroundElement }]}
                  >
                    <ThemedText type="small">{labelOf(c.id)}</ThemedText>
                    <ThemedText type="small" themeColor="muted">
                      {' '}
                      ×{c.weight}
                    </ThemedText>
                  </Pressable>
                ))}
              </View>
            </View>
          ) : (
            <ThemedText type="small" themeColor="muted">
              这个主题还没和别的主题一起出现过 —— 它在等一次新的联系。
            </ThemedText>
          )}
          {themes.some((t) => t.id === selected.id) ? (
            <Button
              label="查看主题详情"
              icon="arrow-forward"
              variant="secondary"
              onPress={() => router.push(`/theme/${selected.id}`)}
              style={styles.detailBtn}
            />
          ) : null}
        </Card>
      ) : topLinks.length > 0 ? (
        <Card style={styles.linksCard}>
          <ThemedText type="smallBold">最紧密的联系</ThemedText>
          {topLinks.map((e, i) => (
            <View key={i} style={styles.linkRow}>
              <Ionicons name="git-compare-outline" size={15} color={Brand.primary} />
              <ThemedText type="small" style={styles.flex1}>
                {labelOf(e.source)} × {labelOf(e.target)}
              </ThemedText>
              <ThemedText type="small" themeColor="muted">
                {e.weight} 次同行
              </ThemedText>
            </View>
          ))}
        </Card>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  empty: { alignItems: 'center', gap: Spacing.three, marginTop: Spacing.six },
  emptyText: { textAlign: 'center', maxWidth: 260 },
  previewBtn: { marginTop: Spacing.two },
  header: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  badge: { paddingHorizontal: Spacing.two, paddingVertical: 2, borderRadius: Radius.pill },
  segmentWrap: { marginTop: Spacing.three },
  refineCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    marginTop: Spacing.three,
  },
  segment: { flexDirection: 'row', borderRadius: Radius.md, padding: 4, gap: 4 },
  segmentItem: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: Radius.sm },
  segmentLabel: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  windowEmpty: { textAlign: 'center', paddingVertical: Spacing.five },
  stats: { flexDirection: 'row', gap: Spacing.two, marginTop: Spacing.three },
  webCard: { marginTop: Spacing.three, paddingVertical: Spacing.three },
  legend: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.three,
    marginTop: Spacing.three,
    justifyContent: 'center',
  },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one },
  dot: { width: 10, height: 10, borderRadius: 5 },
  detailCard: { marginTop: Spacing.three, gap: Spacing.two },
  detailBtn: { marginTop: Spacing.two },
  detailHead: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  detailTitle: { fontWeight: '700', fontSize: 17, flex: 1 },
  connWrap: { gap: Spacing.two, marginTop: Spacing.one },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
    borderRadius: Radius.pill,
  },
  linksCard: { marginTop: Spacing.three, gap: Spacing.two },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  flex1: { flex: 1 },
});
