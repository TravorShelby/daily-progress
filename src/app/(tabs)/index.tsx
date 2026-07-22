import { Ionicons } from '@expo/vector-icons';
import { format } from 'date-fns';
import { zhCN } from 'date-fns/locale';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { AnalysisResultView } from '@/components/analysis-result-view';
import { ProgressPointRow } from '@/components/progress-point-row';
import { Screen } from '@/components/screen';
import { StreakChip } from '@/components/streak-chip';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Radius, Spacing } from '@/constants/theme';
import type { AnalyzeOutcome } from '@/core/analyzer-service';
import { categoryOf, type Theme } from '@/core/models';
import { scorePoints } from '@/core/scoring';
import { hapticLight, hapticSuccess } from '@/services/haptics';
import { useTheme } from '@/hooks/use-theme';
import { useApp } from '@/store/app-context';

function greeting(hour: number) {
  if (hour < 6) return '夜深了';
  if (hour < 11) return '早上好';
  if (hour < 14) return '中午好';
  if (hour < 18) return '下午好';
  return '晚上好';
}

/** 「成长地图 +N」后的细节:只列非零项(新主题 / 新联系)。 */
function growthDetail(newThemes: number, newLinks: number): string {
  const parts: string[] = [];
  if (newThemes > 0) parts.push(`新长出 ${newThemes} 个主题`);
  if (newLinks > 0) parts.push(`新连起 ${newLinks} 条联系`);
  return parts.length ? ` · ${parts.join(' · ')}` : '';
}

export default function TodayScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { today, streak, todayEntries, analyze, saveAnalyzedEntry, usingAI } = useApp();

  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<AnalyzeOutcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  // 保存后的可见确认(web 上 haptic 无效,必须有视觉反馈):触达的主题 + 成长地图 +N。
  const [saved, setSaved] = useState<{
    pointCount: number;
    themes: Theme[];
    newThemes: number;
    newLinks: number;
  } | null>(null);
  const now = new Date();

  // 成功横幅几秒后自动消失。
  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(null), 5000);
    return () => clearTimeout(t);
  }, [saved]);

  async function onAnalyze() {
    const raw = text.trim();
    if (!raw || busy) return;
    setBusy(true);
    setError(null);
    try {
      setPreview(await analyze({ rawText: raw, date: today }));
      hapticLight();
    } catch {
      setError('分析失败了,请稍后再试一次。');
    } finally {
      setBusy(false);
    }
  }

  async function onSave() {
    if (!preview || busy) return;
    setBusy(true);
    setError(null);
    try {
      const { touchedThemes, newThemeCount, newLinkCount } = await saveAnalyzedEntry({
        rawText: text.trim(),
        result: preview.result,
        analyzedBy: preview.analyzedBy,
        date: today,
        source: 'freeText',
      });
      hapticSuccess();
      setSaved({
        pointCount: preview.result.progressPoints.length,
        themes: touchedThemes,
        newThemes: newThemeCount,
        newLinks: newLinkCount,
      });
      setText('');
      setPreview(null);
    } catch {
      setError('保存失败了,你的内容还在,请再试一次。');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <ThemedText type="small" themeColor="textSecondary">
        {format(now, 'M月d日 EEEE', { locale: zhCN })}
      </ThemedText>
      <View style={styles.headerRow}>
        <ThemedText type="subtitle">{greeting(now.getHours())}</ThemedText>
        <StreakChip current={streak.current} />
      </View>

      {preview ? (
        <Card style={styles.previewCard}>
          <AnalysisResultView
            result={preview.result}
            score={scorePoints(preview.result.progressPoints)}
            fallback={preview.analyzedBy === 'heuristic'}
          />
          <View style={styles.previewActions}>
            <Button
              label="重新写"
              variant="secondary"
              icon="arrow-back"
              onPress={() => setPreview(null)}
              style={styles.flex1}
            />
            <Button
              label="保存今天"
              icon="checkmark"
              onPress={onSave}
              loading={busy}
              style={styles.flex2}
            />
          </View>
          {error ? (
            <ThemedText type="small" style={[styles.errorText, { color: theme.danger }]}>
              {error}
            </ThemedText>
          ) : null}
        </Card>
      ) : (
        <>
          {saved ? (
            <Card style={[styles.savedBanner, { borderColor: theme.success }]}>
              <View style={styles.savedHead}>
                <Ionicons name="checkmark-circle" size={22} color={theme.success} />
                <ThemedText type="smallBold" style={{ color: theme.success }}>
                  已记录今天的进步
                </ThemedText>
              </View>

              {saved.themes.length > 0 ? (
                <>
                  <View style={styles.themeChips}>
                    {saved.themes.map((t) => {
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
                  {saved.newThemes + saved.newLinks > 0 ? (
                    <ThemedText type="small" style={{ color: theme.success }}>
                      🌱 成长地图 +{saved.newThemes + saved.newLinks}
                      {growthDetail(saved.newThemes, saved.newLinks)}
                    </ThemedText>
                  ) : (
                    <ThemedText type="small" themeColor="textSecondary">
                      又给成长地图添了一笔。
                    </ThemedText>
                  )}
                </>
              ) : (
                <ThemedText type="small" themeColor="textSecondary">
                  记下了 {saved.pointCount} 个进步,继续加油。
                </ThemedText>
              )}
            </Card>
          ) : null}

          <Card style={styles.inputCard}>
            <ThemedText type="default" style={styles.prompt}>
              今天,你有什么小小的进步?
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              哪怕只是「早睡了半小时」「读完一章书」。写一句话就好。
            </ThemedText>
            <TextInput
              value={text}
              onChangeText={(t) => {
                setText(t);
                if (saved) setSaved(null);
              }}
              placeholder="今天我…"
              placeholderTextColor={theme.muted}
              multiline
              style={[styles.input, { color: theme.text, backgroundColor: theme.backgroundElement }]}
              textAlignVertical="top"
              editable={!busy}
            />
            <Button
              label="看见我的进步"
              icon="sparkles"
              onPress={onAnalyze}
              loading={busy}
              disabled={!text.trim()}
            />
            <View style={styles.modeRow}>
              <Ionicons
                name={usingAI ? 'flash' : 'hardware-chip-outline'}
                size={13}
                color={theme.muted}
              />
              <ThemedText type="small" themeColor="muted">
                {usingAI ? 'AI 助手已开启' : '本地模式 · 设置里填 API Key 可启用 AI'}
              </ThemedText>
            </View>
            {error ? (
              <ThemedText type="small" style={[styles.errorText, { color: theme.danger }]}>
                {error}
              </ThemedText>
            ) : null}
          </Card>

          <Button
            label="不知道写什么?让 AI 问问你"
            icon="chatbubbles-outline"
            variant="secondary"
            onPress={() => router.push('/guided')}
            style={styles.guidedBtn}
          />

          <Button
            label="和 AI 教练聊聊"
            icon="sparkles-outline"
            variant="secondary"
            onPress={() => router.push('/chat')}
            style={styles.guidedBtn}
          />

          {todayEntries.length > 0 ? (
            <View style={styles.todayWrap}>
              <ThemedText type="smallBold" themeColor="textSecondary">
                今天已记录
              </ThemedText>
              {todayEntries.map((e) => (
                <Card key={e.id} style={styles.todayCard}>
                  {e.progressPoints.map((p) => (
                    <ProgressPointRow key={p.id} point={p} />
                  ))}
                </Card>
              ))}
            </View>
          ) : null}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: Spacing.one,
    marginBottom: Spacing.four,
  },
  savedBanner: { gap: Spacing.two, marginBottom: Spacing.three, backgroundColor: '#16A34A14' },
  savedHead: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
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
  inputCard: { gap: Spacing.two },
  prompt: { fontWeight: '700', fontSize: 18 },
  input: {
    minHeight: 120,
    borderRadius: Radius.md,
    padding: Spacing.three,
    fontSize: 16,
    lineHeight: 24,
    marginTop: Spacing.two,
    marginBottom: Spacing.two,
  },
  modeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, justifyContent: 'center' },
  guidedBtn: { marginTop: Spacing.three },
  previewCard: { gap: Spacing.three },
  previewActions: { flexDirection: 'row', gap: Spacing.three, marginTop: Spacing.one },
  flex1: { flex: 1 },
  flex2: { flex: 2 },
  todayWrap: { marginTop: Spacing.five, gap: Spacing.three },
  todayCard: { gap: Spacing.three },
  errorText: { textAlign: 'center', marginTop: Spacing.two },
});
