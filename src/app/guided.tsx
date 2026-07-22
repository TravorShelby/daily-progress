import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { AnalysisResultView } from '@/components/analysis-result-view';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Brand, Radius, Spacing } from '@/constants/theme';
import type { AnalyzeOutcome } from '@/core/analyzer-service';
import { scorePoints } from '@/core/scoring';
import { hapticSuccess } from '@/services/haptics';
import { useTheme } from '@/hooks/use-theme';
import { useApp } from '@/store/app-context';

type Phase = 'loading' | 'questions' | 'analyzing' | 'result' | 'error';

export default function GuidedScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { today, guidedQuestions, compileGuided, saveAnalyzedEntry } = useApp();

  const [phase, setPhase] = useState<Phase>('loading');
  const [questions, setQuestions] = useState<string[]>([]);
  const [answers, setAnswers] = useState<string[]>([]);
  const [step, setStep] = useState(0);
  const [outcome, setOutcome] = useState<AnalyzeOutcome | null>(null);
  const [busy, setBusy] = useState(false);

  const loadQuestions = useCallback(async () => {
    setPhase('loading');
    try {
      const qs = await guidedQuestions();
      setQuestions(qs);
      setAnswers(new Array(qs.length).fill(''));
      setStep(0);
      setPhase('questions');
    } catch {
      setPhase('error');
    }
  }, [guidedQuestions]);

  useEffect(() => {
    void loadQuestions();
  }, [loadQuestions]);

  function setAnswer(value: string) {
    setAnswers((prev) => prev.map((a, i) => (i === step ? value : a)));
  }

  async function next() {
    if (step < questions.length - 1) {
      setStep(step + 1);
      return;
    }
    setPhase('analyzing');
    try {
      const result = await compileGuided(
        questions.map((q, i) => ({ question: q, answer: answers[i] ?? '' })),
      );
      setOutcome(result);
      setPhase('result');
    } catch {
      setPhase('error');
    }
  }

  async function save() {
    if (!outcome || busy) return;
    setBusy(true);
    try {
      const rawText = questions
        .map((q, i) => (answers[i]?.trim() ? `${q} ${answers[i].trim()}` : ''))
        .filter(Boolean)
        .join('\n');
      await saveAnalyzedEntry({
        rawText,
        result: outcome.result,
        analyzedBy: outcome.analyzedBy,
        date: today,
        source: 'guided',
      });
      hapticSuccess();
      router.back();
    } finally {
      setBusy(false);
    }
  }

  const isLast = step === questions.length - 1;

  return (
    <Screen>
      <View style={styles.header}>
        <ThemedText type="smallBold" themeColor="textSecondary">
          引导式记录
        </ThemedText>
        <Pressable
          onPress={() => router.back()}
          accessibilityLabel="关闭"
          accessibilityRole="button"
          hitSlop={10}
        >
          <Ionicons name="close" size={24} color={theme.textSecondary} />
        </Pressable>
      </View>

      {phase === 'loading' || phase === 'analyzing' ? (
        <View style={styles.center}>
          <ActivityIndicator color={Brand.primary} size="large" />
          <ThemedText type="small" themeColor="textSecondary">
            {phase === 'loading' ? '正在准备问题…' : '正在看见你的进步…'}
          </ThemedText>
        </View>
      ) : null}

      {phase === 'questions' ? (
        <View style={styles.qWrap}>
          <View style={styles.progressRow}>
            {questions.map((_, i) => (
              <View
                key={i}
                style={[
                  styles.progressDot,
                  { backgroundColor: i <= step ? Brand.primary : theme.border },
                ]}
              />
            ))}
          </View>
          <ThemedText type="small" themeColor="muted">
            第 {step + 1} / {questions.length} 个
          </ThemedText>
          <ThemedText type="title" style={styles.question}>
            {questions[step]}
          </ThemedText>
          <TextInput
            value={answers[step] ?? ''}
            onChangeText={setAnswer}
            placeholder="写下来,哪怕一点点…"
            placeholderTextColor={theme.muted}
            multiline
            autoFocus
            style={[styles.input, { color: theme.text, backgroundColor: theme.backgroundElement }]}
            textAlignVertical="top"
          />
          <View style={styles.actions}>
            {step > 0 ? (
              <Button
                label="上一个"
                variant="secondary"
                icon="arrow-back"
                onPress={() => setStep(step - 1)}
                style={styles.flex1}
              />
            ) : null}
            <Button
              label={isLast ? '看见我的进步' : '下一个'}
              icon={isLast ? 'sparkles' : 'arrow-forward'}
              onPress={next}
              style={styles.flex2}
            />
          </View>
          <Pressable onPress={next} style={styles.skip} accessibilityRole="button">
            <ThemedText type="small" themeColor="muted">
              跳过这题
            </ThemedText>
          </Pressable>
        </View>
      ) : null}

      {phase === 'result' && outcome ? (
        <View style={styles.resultWrap}>
          <AnalysisResultView
            result={outcome.result}
            score={scorePoints(outcome.result.progressPoints)}
            fallback={outcome.analyzedBy === 'heuristic'}
          />
          <Button label="保存今天" icon="checkmark" onPress={save} loading={busy} />
        </View>
      ) : null}

      {phase === 'error' ? (
        <View style={styles.center}>
          <Ionicons name="cloud-offline-outline" size={40} color={theme.muted} />
          <ThemedText type="small" themeColor="textSecondary">
            出了点小问题,请重试。
          </ThemedText>
          <Button label="重试" icon="refresh" onPress={loadQuestions} />
          <Button label="返回" variant="ghost" onPress={() => router.back()} />
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.three,
  },
  center: { alignItems: 'center', justifyContent: 'center', gap: Spacing.three, marginTop: Spacing.six },
  qWrap: { gap: Spacing.three },
  progressRow: { flexDirection: 'row', gap: Spacing.two },
  progressDot: { flex: 1, height: 4, borderRadius: 2 },
  question: { fontSize: 26, lineHeight: 36, marginTop: Spacing.two },
  input: {
    minHeight: 140,
    borderRadius: Radius.md,
    padding: Spacing.three,
    fontSize: 17,
    lineHeight: 26,
  },
  actions: { flexDirection: 'row', gap: Spacing.three },
  flex1: { flex: 1 },
  flex2: { flex: 2 },
  skip: { alignSelf: 'center', paddingVertical: Spacing.two },
  resultWrap: { gap: Spacing.four },
});
