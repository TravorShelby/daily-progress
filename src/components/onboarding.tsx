import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Brand, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useApp } from '@/store/app-context';

type Slide = { icon: keyof typeof Ionicons.glyphMap; title: string; body: string };

const SLIDES: Slide[] = [
  {
    icon: 'trending-up',
    title: '每天进步一点点',
    body: '1.01 的 365 次方 ≈ 37.8。\n大多数人不是没有进步,\n而是看不见自己的进步。',
  },
  {
    icon: 'sparkles',
    title: '写一句话,看见进步',
    body: '记下今天做了什么,哪怕很小。\nAI 帮你提炼成可衡量、\n可视化的进步,并给你鼓励。',
  },
  {
    icon: 'shield-checkmark',
    title: '数据只属于你',
    body: '本地优先,记录只存在你的设备上,\n不上传、不需要账号。\n随时可以导出备份。',
  },
];

export function Onboarding() {
  const theme = useTheme();
  const { updateSettings } = useApp();
  const [i, setI] = useState(0);
  const slide = SLIDES[i];
  const last = i === SLIDES.length - 1;

  return (
    <View style={[StyleSheet.absoluteFill, styles.root, { backgroundColor: theme.background }]}>
      <SafeAreaView style={styles.safe}>
        <View style={styles.body}>
          <View style={[styles.iconWrap, { backgroundColor: Brand.primaryLight }]}>
            <Ionicons name={slide.icon} size={56} color={Brand.primary} />
          </View>
          <ThemedText type="title" style={styles.title}>
            {slide.title}
          </ThemedText>
          <ThemedText type="default" themeColor="textSecondary" style={styles.bodyText}>
            {slide.body}
          </ThemedText>
        </View>

        <View style={styles.footer}>
          <View style={styles.dots}>
            {SLIDES.map((_, idx) => (
              <View
                key={idx}
                style={[
                  styles.dot,
                  idx === i
                    ? { backgroundColor: Brand.primary, width: 20 }
                    : { backgroundColor: theme.border },
                ]}
              />
            ))}
          </View>
          <Button
            label={last ? '开始记录' : '下一步'}
            icon={last ? 'arrow-forward' : undefined}
            onPress={() => (last ? updateSettings({ onboarded: true }) : setI(i + 1))}
          />
          {!last ? (
            <Button
              label="跳过"
              variant="ghost"
              onPress={() => updateSettings({ onboarded: true })}
              style={styles.skip}
            />
          ) : null}
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { zIndex: 100 },
  safe: { flex: 1, paddingHorizontal: Spacing.four },
  body: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Spacing.four },
  iconWrap: {
    width: 120,
    height: 120,
    borderRadius: Radius.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { textAlign: 'center', fontSize: 32 },
  bodyText: { textAlign: 'center', lineHeight: 28 },
  footer: { gap: Spacing.three, paddingBottom: Spacing.four },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6, marginBottom: Spacing.two },
  dot: { width: 8, height: 8, borderRadius: 4 },
  skip: { alignSelf: 'center' },
});
