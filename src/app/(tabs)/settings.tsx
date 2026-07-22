import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { type ReactNode, useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Switch, TextInput, View } from 'react-native';

import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Brand, Radius, Spacing } from '@/constants/theme';
import { describeEntitlement } from '@/core/entitlement';
import type { AiProvider, ThemePref } from '@/core/models';
import { exportBundle, pickAndReadBundle } from '@/services/backup';
import { confirm } from '@/services/dialog';
import { applyReminder } from '@/services/notifications';
import { useTheme } from '@/hooks/use-theme';
import { useApp } from '@/store/app-context';

const REMINDER_TIMES = [
  { hour: 8, minute: 0, label: '早 8:00' },
  { hour: 12, minute: 30, label: '午 12:30' },
  { hour: 21, minute: 0, label: '晚 9:00' },
  { hour: 22, minute: 30, label: '晚 10:30' },
];

const THEMES: { key: ThemePref; label: string }[] = [
  { key: 'system', label: '跟随系统' },
  { key: 'light', label: '浅色' },
  { key: 'dark', label: '深色' },
];

const PROVIDERS: { key: AiProvider; label: string }[] = [
  { key: 'claude', label: 'Claude' },
  { key: 'deepseek', label: 'DeepSeek' },
  { key: 'custom', label: '自定义' },
];

const PROVIDER_META: Record<
  AiProvider,
  { name: string; placeholder: string; help?: { url: string; label: string } }
> = {
  claude: {
    name: 'Claude API Key',
    placeholder: '粘贴 sk-ant-…',
    help: { url: 'https://console.anthropic.com/settings/keys', label: '如何获取 Claude Key?' },
  },
  deepseek: {
    name: 'DeepSeek API Key',
    placeholder: '粘贴 sk-…',
    help: { url: 'https://platform.deepseek.com/api_keys', label: '如何获取 DeepSeek Key?' },
  },
  custom: { name: 'API Key', placeholder: '粘贴 API Key' },
};

const CLAUDE_MODELS = [
  { id: 'claude-haiku-4-5-20251001', label: '快速 (Haiku)' },
  { id: 'claude-sonnet-4-6', label: '细腻 (Sonnet)' },
];

const DEEPSEEK_MODELS = [
  { id: 'deepseek-v4-flash', label: '快速 (Flash)' },
  { id: 'deepseek-v4-pro', label: '强大 (Pro)' },
];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <ThemedText type="smallBold" themeColor="textSecondary" style={styles.sectionTitle}>
        {title}
      </ThemedText>
      <Card>{children}</Card>
    </View>
  );
}

function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      style={[
        styles.chip,
        { borderColor: active ? Brand.primary : theme.border, backgroundColor: active ? Brand.primaryLight : 'transparent' },
      ]}
    >
      <ThemedText type="small" style={{ color: active ? Brand.primaryDark : theme.textSecondary, fontWeight: '600' }}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

export default function SettingsScreen() {
  const theme = useTheme();
  const router = useRouter();
  const {
    settings,
    apiKey,
    hasApiKey,
    usingAI,
    updateApiKey,
    updateSettings,
    exportData,
    importData,
    clearAllData,
    isPro,
    entitlement,
    resetEntitlement,
  } = useApp();

  const [keyDraft, setKeyDraft] = useState('');
  const [editingKey, setEditingKey] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const provider = settings.aiProvider;
  const meta = PROVIDER_META[provider];
  const aiStatus = usingAI ? '已开启' : hasApiKey ? '待完善' : '未设置';

  // 自定义(OpenAI 兼容)的 Base URL / 模型名:本地草稿,失焦时落库;设置异步加载后同步
  const [customBase, setCustomBase] = useState(settings.customBaseUrl);
  const [customModelDraft, setCustomModelDraft] = useState(settings.customModel);
  useEffect(() => setCustomBase(settings.customBaseUrl), [settings.customBaseUrl]);
  useEffect(() => setCustomModelDraft(settings.customModel), [settings.customModel]);

  function flash(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  }

  async function saveKey() {
    await updateApiKey(keyDraft);
    setKeyDraft('');
    setEditingKey(false);
    flash('已保存,AI 助手已开启');
  }
  async function removeKey() {
    if (!(await confirm('删除已保存的 API Key?', { confirmLabel: '删除', destructive: true }))) return;
    await updateApiKey(null);
    flash('已删除,回到本地模式');
  }

  async function onExport() {
    if (!isPro) {
      router.push('/paywall'); // 数据导出是会员功能
      return;
    }
    try {
      await exportBundle(await exportData());
      flash('已导出备份');
    } catch (e) {
      flash('导出失败:' + (e as Error).message);
    }
  }
  async function onImport() {
    const res = await pickAndReadBundle();
    if (!res.ok) {
      if (res.reason !== 'canceled') flash('导入失败:' + res.reason);
      return;
    }
    if (!(await confirm(`将导入 ${res.bundle.entries.length} 条记录并与现有数据合并,继续?`, { confirmLabel: '导入' })))
      return;
    await importData(res.bundle, 'merge');
    flash('已导入');
  }
  async function onClear() {
    if (!(await confirm('清空所有记录和设置?此操作不可恢复。', { confirmLabel: '清空', destructive: true }))) return;
    await clearAllData();
    flash('已清空');
  }

  async function setReminderEnabled(enabled: boolean) {
    const r = settings.reminder;
    if (!enabled) {
      await applyReminder({ ...r, enabled: false });
      await updateSettings({ reminder: { ...r, enabled: false } });
      return;
    }
    if (Platform.OS === 'web') {
      await updateSettings({ reminder: { ...r, enabled: true } });
      flash('网页版仅保存偏好,提醒在手机 App 里生效');
      return;
    }
    const ok = await applyReminder({ ...r, enabled: true });
    await updateSettings({ reminder: { ...r, enabled: ok } });
    if (!ok) flash('需要在系统设置里允许通知');
  }

  async function setReminderTime(hour: number, minute: number) {
    const r = { ...settings.reminder, hour, minute };
    await updateSettings({ reminder: r });
    if (r.enabled) await applyReminder(r);
  }

  const maskedKey = apiKey ? `${apiKey.slice(0, 8)}••••••••${apiKey.slice(-4)}` : '';

  return (
    <Screen>
      <ThemedText type="subtitle">我的</ThemedText>

      {/* 会员 */}
      <Section title="会员">
        <View style={styles.aiHead}>
          <Ionicons
            name={isPro ? 'ribbon' : 'ribbon-outline'}
            size={20}
            color={isPro ? Brand.primary : theme.muted}
          />
          <ThemedText type="default" style={styles.flex1}>
            {describeEntitlement(entitlement, new Date().toISOString())}
          </ThemedText>
        </View>
        <Button
          label={isPro ? '管理会员' : '升级到会员'}
          variant={isPro ? 'secondary' : 'primary'}
          icon={isPro ? 'settings-outline' : 'sparkles'}
          onPress={() => router.push('/paywall')}
          style={styles.dataBtn}
        />
        {__DEV__ ? (
          <Button
            label="开发:重置为免费"
            variant="ghost"
            onPress={() => {
              void resetEntitlement();
              flash('已重置为免费');
            }}
          />
        ) : null}
      </Section>

      {/* AI 助手 */}
      <Section title="AI 助手">
        {/* 模型来源 */}
        <ThemedText type="small" themeColor="textSecondary" style={styles.subLabel}>
          模型来源
        </ThemedText>
        <View style={styles.chips}>
          {PROVIDERS.map((p) => (
            <Chip
              key={p.key}
              label={p.label}
              active={provider === p.key}
              onPress={() => {
                setEditingKey(false);
                setKeyDraft('');
                updateSettings({ aiProvider: p.key });
              }}
            />
          ))}
        </View>

        <View style={styles.divider} />

        <View style={styles.aiHead}>
          <Ionicons name={usingAI ? 'sparkles' : 'sparkles-outline'} size={18} color={usingAI ? Brand.primary : theme.muted} />
          <ThemedText type="default" style={styles.flex1}>
            {meta.name}
          </ThemedText>
          <View style={[styles.statusDot, { backgroundColor: usingAI ? Brand.primary : theme.muted }]} />
          <ThemedText type="small" themeColor="textSecondary">
            {aiStatus}
          </ThemedText>
        </View>

        {hasApiKey && !editingKey ? (
          <>
            <ThemedText type="small" themeColor="muted" style={styles.masked}>
              {maskedKey}
            </ThemedText>
            <View style={styles.row2}>
              <Button label="更换" variant="secondary" onPress={() => setEditingKey(true)} style={styles.flex1} />
              <Button label="删除" variant="secondary" onPress={removeKey} style={styles.flex1} />
            </View>
          </>
        ) : (
          <>
            <TextInput
              value={keyDraft}
              onChangeText={setKeyDraft}
              placeholder={meta.placeholder}
              placeholderTextColor={theme.muted}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
              style={[styles.input, { color: theme.text, backgroundColor: theme.backgroundElement, borderColor: theme.border }]}
            />
            <View style={styles.row2}>
              {editingKey ? (
                <Button label="取消" variant="secondary" onPress={() => { setEditingKey(false); setKeyDraft(''); }} style={styles.flex1} />
              ) : null}
              <Button label="保存" onPress={saveKey} disabled={!keyDraft.trim()} style={styles.flex2} />
            </View>
          </>
        )}
        {meta.help ? (
          <Pressable onPress={() => WebBrowser.openBrowserAsync(meta.help!.url)} style={styles.link}>
            <Ionicons name="open-outline" size={13} color={Brand.primary} />
            <ThemedText type="small" style={{ color: Brand.primary }}>
              {meta.help.label}
            </ThemedText>
          </Pressable>
        ) : null}
        {Platform.OS === 'web' ? (
          <ThemedText type="small" themeColor="muted" style={styles.webNote}>
            Key 仅存于本浏览器,请勿在公共设备保存;若网页直连 AI 失败,可改在手机 App 使用。
          </ThemedText>
        ) : null}

        <View style={styles.divider} />

        {provider === 'custom' ? (
          <>
            <ThemedText type="small" themeColor="textSecondary" style={styles.subLabel}>
              接口地址 (Base URL)
            </ThemedText>
            <TextInput
              value={customBase}
              onChangeText={setCustomBase}
              onEndEditing={(e) => updateSettings({ customBaseUrl: e.nativeEvent.text.trim() })}
              placeholder="https://api.openai.com/v1"
              placeholderTextColor={theme.muted}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              style={[styles.input, { color: theme.text, backgroundColor: theme.backgroundElement, borderColor: theme.border }]}
            />
            <ThemedText type="small" themeColor="textSecondary" style={[styles.subLabel, styles.fieldGap]}>
              模型名
            </ThemedText>
            <TextInput
              value={customModelDraft}
              onChangeText={setCustomModelDraft}
              onEndEditing={(e) => updateSettings({ customModel: e.nativeEvent.text.trim() })}
              placeholder="gpt-4o-mini / deepseek-chat / moonshot-v1-8k"
              placeholderTextColor={theme.muted}
              autoCapitalize="none"
              autoCorrect={false}
              style={[styles.input, { color: theme.text, backgroundColor: theme.backgroundElement, borderColor: theme.border }]}
            />
            <ThemedText type="small" themeColor="muted" style={styles.webNote}>
              任何 OpenAI 兼容(/chat/completions)的服务都可用,例:OpenAI、Kimi、通义、硅基流动、本地 Ollama。
            </ThemedText>
          </>
        ) : (
          <>
            <ThemedText type="small" themeColor="textSecondary" style={styles.subLabel}>
              回应风格
            </ThemedText>
            <View style={styles.chips}>
              {(provider === 'deepseek' ? DEEPSEEK_MODELS : CLAUDE_MODELS).map((m) => (
                <Chip
                  key={m.id}
                  label={m.label}
                  active={(provider === 'deepseek' ? settings.deepseekModel : settings.claudeModel) === m.id}
                  onPress={() =>
                    updateSettings(provider === 'deepseek' ? { deepseekModel: m.id } : { claudeModel: m.id })
                  }
                />
              ))}
            </View>
          </>
        )}
      </Section>

      {/* 每日提醒 */}
      <Section title="每日提醒">
        <View style={styles.aiHead}>
          <Ionicons name="notifications-outline" size={18} color={theme.textSecondary} />
          <ThemedText type="default" style={styles.flex1}>
            提醒记录今天的进步
          </ThemedText>
          <Switch
            value={settings.reminder.enabled}
            onValueChange={setReminderEnabled}
            trackColor={{ true: Brand.primary }}
          />
        </View>
        {settings.reminder.enabled ? (
          <View style={styles.chips}>
            {REMINDER_TIMES.map((t) => (
              <Chip
                key={t.label}
                label={t.label}
                active={settings.reminder.hour === t.hour && settings.reminder.minute === t.minute}
                onPress={() => setReminderTime(t.hour, t.minute)}
              />
            ))}
          </View>
        ) : null}
      </Section>

      {/* 外观 */}
      <Section title="外观">
        <View style={styles.chips}>
          {THEMES.map((t) => (
            <Chip key={t.key} label={t.label} active={settings.theme === t.key} onPress={() => updateSettings({ theme: t.key })} />
          ))}
        </View>
      </Section>

      {/* 数据 */}
      <Section title="数据">
        <Button label={isPro ? '导出备份' : '导出备份(会员)'} variant="secondary" icon={isPro ? 'cloud-upload-outline' : 'lock-closed'} onPress={onExport} style={styles.dataBtn} />
        <Button label="导入恢复" variant="secondary" icon="cloud-download-outline" onPress={onImport} style={styles.dataBtn} />
        <Pressable onPress={onClear} style={styles.clearRow} accessibilityRole="button">
          <Ionicons name="trash-outline" size={16} color={theme.danger} />
          <ThemedText type="small" style={{ color: theme.danger }}>
            清空所有数据
          </ThemedText>
        </Pressable>
      </Section>

      {/* 关于 */}
      <Section title="关于">
        <ThemedText type="default" style={styles.aboutTitle}>
          每日进步
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary" style={styles.aboutBody}>
          每天进步一点点,攒起来就是了不起的改变。{'\n'}
          本地优先 · 数据只在你的设备上 · v1.0.0
        </ThemedText>
      </Section>

      {toast ? (
        <View style={[styles.toast, { backgroundColor: theme.text }]}>
          <ThemedText type="smallBold" style={{ color: theme.background }}>
            {toast}
          </ThemedText>
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  section: { marginTop: Spacing.four, gap: Spacing.two },
  sectionTitle: { marginLeft: Spacing.one },
  aiHead: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  flex1: { flex: 1 },
  flex2: { flex: 2 },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  masked: { marginTop: Spacing.three, fontFamily: 'monospace' },
  input: {
    marginTop: Spacing.three,
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Spacing.three,
    fontSize: 15,
  },
  row2: { flexDirection: 'row', gap: Spacing.three, marginTop: Spacing.three },
  link: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: Spacing.three },
  webNote: { marginTop: Spacing.two, lineHeight: 18 },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: '#88888833', marginVertical: Spacing.three },
  subLabel: { marginBottom: Spacing.two },
  fieldGap: { marginTop: Spacing.three },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two, marginTop: Spacing.one },
  chip: { paddingHorizontal: Spacing.three, paddingVertical: 8, borderRadius: Radius.pill, borderWidth: 1 },
  dataBtn: { marginBottom: Spacing.two, justifyContent: 'flex-start' },
  clearRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.two, justifyContent: 'center' },
  aboutTitle: { fontWeight: '700' },
  aboutBody: { marginTop: Spacing.one, lineHeight: 22 },
  toast: {
    position: 'absolute',
    bottom: Spacing.four,
    alignSelf: 'center',
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.three,
    borderRadius: Radius.pill,
  },
});
