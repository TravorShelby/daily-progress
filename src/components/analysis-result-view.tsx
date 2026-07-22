import { StyleSheet, View } from 'react-native';

import { ProgressPointRow } from '@/components/progress-point-row';
import { ScoreRing } from '@/components/score-ring';
import { ThemedText } from '@/components/themed-text';
import { Brand, Radius, Spacing } from '@/constants/theme';
import type { AnalyzeResult } from '@/core/analyzer';
import { scoreBand } from '@/core/scoring';

const BAND_LABEL: Record<string, string> = {
  spark: '起步',
  good: '不错',
  great: '很棒',
  shine: '闪耀',
};

/** 复用的分析结果展示:分数环 + 鼓励语 + 进步点列表。被「今天」与「引导」两处复用。 */
export function AnalysisResultView({
  result,
  score,
  fallback = false,
}: {
  result: AnalyzeResult;
  score: number;
  fallback?: boolean;
}) {
  return (
    <View style={styles.wrap}>
      <View style={styles.ringWrap}>
        <ScoreRing score={score} label={`进步分 · ${BAND_LABEL[scoreBand(score)]}`} />
      </View>
      <View style={[styles.encourage, { backgroundColor: Brand.primaryLight }]}>
        <ThemedText style={styles.encourageText}>{result.encouragement}</ThemedText>
      </View>
      <ThemedText type="smallBold" themeColor="textSecondary">
        看见了 {result.progressPoints.length} 个进步
      </ThemedText>
      <View style={styles.points}>
        {result.progressPoints.map((p, i) => (
          <ProgressPointRow key={i} point={p} />
        ))}
      </View>
      {fallback ? (
        <ThemedText type="small" themeColor="muted" style={styles.fallbackNote}>
          本地分析 · 填入 API Key 后由 AI 提炼会更懂你
        </ThemedText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing.three },
  ringWrap: { alignItems: 'center', marginTop: Spacing.one },
  encourage: { padding: Spacing.three, borderRadius: Radius.md },
  encourageText: { color: Brand.primaryDark, fontWeight: '600' },
  points: { gap: Spacing.three },
  fallbackNote: { textAlign: 'center' },
});
