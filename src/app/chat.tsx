/**
 * 「进步教练」对话页:跟当前选定的 AI(Claude / DeepSeek / 自定义)多轮聊天。
 * 对话会带上你最近的进步语境(连续天数、常进步方向、最近小结),所以它更像懂你的教练而非泛聊。
 * 无 key/未启用 AI 时顶部提示,并由本地兜底给一句诚实温暖的话。入口在「今天」页。
 */
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Brand, MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import type { ChatMessage } from '@/core/analyzer';
import type { CoachEvent } from '@/core/coach-agent';
import type { Theme } from '@/core/models';
import { hapticLight } from '@/services/haptics';
import { useTheme } from '@/hooks/use-theme';
import { useApp } from '@/store/app-context';

const GREETING: ChatMessage = {
  role: 'assistant',
  content:
    '嗨,我是你的进步教练 🌱 想聊什么都行——也可以让我帮你记一笔今天的进步,或问问你最近的成长。',
};

/** 写操作的撤销描述:记录写入 → 删记录;主题整理 → 用快照还原。 */
type UndoAction =
  | { kind: 'entry'; entryId: string; label: string }
  | { kind: 'themes'; snapshot: Theme[]; label: string };

export default function ChatScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { coach, deleteEntry, restoreThemes, usingAI, getChatHistory, persistChatHistory, clearChatHistory } =
    useApp();

  const [messages, setMessages] = useState<ChatMessage[]>([GREETING]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [activity, setActivity] = useState<string[]>([]); // 本轮工具活动(记录中/查记录),瞬态
  // 撤销描述(标签联合):记录写入(删)/ 主题整理(快照还原)。仅当次会话瞬态。
  const [lastWrite, setLastWrite] = useState<UndoAction | null>(null);
  const scrollRef = useRef<ScrollView>(null);

  // 挂载时加载落库的对话(单线程);空则保留开场白。开场白本身不落库。
  useEffect(() => {
    let alive = true;
    getChatHistory().then((h) => {
      if (alive && h.length) setMessages(h);
    });
    return () => {
      alive = false;
    };
  }, [getChatHistory]);

  useEffect(() => {
    const t = setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 60);
    return () => clearTimeout(t);
  }, [messages, busy]);

  async function send() {
    const content = text.trim();
    if (!content || busy) return;
    const next: ChatMessage[] = [...messages, { role: 'user', content }];
    setMessages(next);
    setText('');
    setBusy(true);
    setActivity([]);
    setLastWrite(null); // 新一轮:清掉上次的「撤销」
    hapticLight();
    try {
      const history = next.filter((m) => m !== GREETING); // 开场白不算对话历史
      // 教练自主读写记录:onEvent 把工具活动流式显示,写操作记下 entryId 供撤销
      const out = await coach(history, (e: CoachEvent) => {
        if (e.type === 'tool_call') {
          setActivity((prev) => [
            ...prev,
            e.call.name === 'saveProgress' ? '📝 记录中…' : '🔎 看看你的记录…',
          ]);
        } else if (e.type === 'tool_result') {
          setActivity((prev) => [...prev, `${e.result.ok ? '✅' : '⚠️'} ${e.result.summary}`]);
          if (e.write && e.result.ok) {
            // 按结果 data 形状决定撤销方式:记录写入 → 删;主题整理 → 快照还原
            const data = e.result.data as { entryId?: string; themesBefore?: Theme[] } | undefined;
            if (data?.entryId) {
              setLastWrite({ kind: 'entry', entryId: data.entryId, label: '撤销刚记的这一条' });
            } else if (data?.themesBefore) {
              setLastWrite({ kind: 'themes', snapshot: data.themesBefore, label: '撤销这次整理' });
            }
          }
        }
      });
      const withReply: ChatMessage[] = [...next, { role: 'assistant', content: out.finalText }];
      setMessages(withReply);
      void persistChatHistory(withReply.filter((m) => m !== GREETING)); // 成功问答落库
    } catch (e) {
      // 把真实原因显示出来(401=key、404=模型、网络/跨域等),方便定位
      const reason = (e as Error)?.message?.slice(0, 160) || '未知错误';
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: `没接上 😕 ${reason}\n\n若是 401,多半是 API key 不对或没额度,去「我的」重新填一次;反复连不上可换到手机 App 再试。`,
        },
      ]);
    } finally {
      setBusy(false);
      setActivity([]);
    }
  }

  async function undoLastWrite() {
    if (!lastWrite) return;
    const w = lastWrite;
    setLastWrite(null);
    hapticLight();
    if (w.kind === 'entry') {
      await deleteEntry(w.entryId);
      setMessages((prev) => [...prev, { role: 'assistant', content: '好,这一条我撤掉了,没记下。' }]);
    } else {
      await restoreThemes(w.snapshot);
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: '好,这次整理我撤回了,主题恢复原样。' },
      ]);
    }
  }

  async function newConversation() {
    if (busy) return;
    await clearChatHistory();
    setMessages([GREETING]);
    setText('');
    setActivity([]);
    setLastWrite(null);
  }

  const canSend = !!text.trim() && !busy;
  // 只有开场白 = 空对话,「新对话」无意义,不显示
  const hasHistory = messages.some((m) => m !== GREETING);

  return (
    // KeyboardAvoidingView 必须是最外层容器,才能相对整屏正确测量键盘高度、把底部输入框顶上来。
    <KeyboardAvoidingView
      style={[styles.root, { backgroundColor: theme.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={0}
    >
      <SafeAreaView style={styles.flex} edges={['top', 'left', 'right', 'bottom']}>
        <View style={styles.frame}>
            <View style={styles.header}>
              <View style={styles.headerTitle}>
                <Ionicons name="sparkles" size={18} color={Brand.primary} />
                <ThemedText type="subtitle">进步教练</ThemedText>
              </View>
              <View style={styles.headerActions}>
                {hasHistory ? (
                  <Pressable
                    onPress={newConversation}
                    hitSlop={10}
                    accessibilityLabel="新对话"
                    accessibilityRole="button"
                  >
                    <Ionicons name="create-outline" size={22} color={theme.textSecondary} />
                  </Pressable>
                ) : null}
                <Pressable
                  onPress={() => router.back()}
                  hitSlop={10}
                  accessibilityLabel="关闭"
                  accessibilityRole="button"
                >
                  <Ionicons name="close" size={24} color={theme.textSecondary} />
                </Pressable>
              </View>
            </View>

            {!usingAI ? (
              <Pressable
                onPress={() => router.push('/settings')}
                style={[styles.banner, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}
                accessibilityRole="button"
              >
                <Ionicons name="information-circle-outline" size={16} color={theme.textSecondary} />
                <ThemedText type="small" themeColor="textSecondary" style={styles.flex1}>
                  现在是本地模式,聊天体验有限。点这里去「我的」启用 AI(Claude / DeepSeek)。
                </ThemedText>
                <Ionicons name="chevron-forward" size={16} color={theme.muted} />
              </Pressable>
            ) : null}

            <ScrollView
              ref={scrollRef}
              style={styles.flex}
              contentContainerStyle={styles.messages}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {messages.map((m, i) => (
                <View
                  key={i}
                  style={[
                    styles.bubble,
                    m.role === 'user'
                      ? [styles.userBubble, { backgroundColor: Brand.primary }]
                      : [styles.aiBubble, { backgroundColor: theme.card, borderColor: theme.border }],
                  ]}
                >
                  <ThemedText
                    type="default"
                    style={m.role === 'user' ? styles.userText : { color: theme.text }}
                  >
                    {m.content}
                  </ThemedText>
                </View>
              ))}
              {busy ? (
                <View style={[styles.bubble, styles.aiBubble, { backgroundColor: theme.card, borderColor: theme.border }]}>
                  {activity.map((a, i) => (
                    <ThemedText
                      key={i}
                      type="small"
                      themeColor="textSecondary"
                      style={styles.activityLine}
                    >
                      {a}
                    </ThemedText>
                  ))}
                  <ActivityIndicator color={Brand.primary} size="small" />
                </View>
              ) : null}

              {!busy && lastWrite ? (
                <Pressable
                  onPress={undoLastWrite}
                  style={[
                    styles.undoBar,
                    { borderColor: theme.border, backgroundColor: theme.backgroundElement },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={lastWrite.label}
                >
                  <Ionicons name="arrow-undo-outline" size={15} color={theme.textSecondary} />
                  <ThemedText type="small" themeColor="textSecondary">
                    {lastWrite.label}
                  </ThemedText>
                </Pressable>
              ) : null}
            </ScrollView>

            <View style={[styles.inputRow, { borderTopColor: theme.border }]}>
              <TextInput
                value={text}
                onChangeText={setText}
                placeholder="跟教练说点什么…"
                placeholderTextColor={theme.muted}
                multiline
                editable={!busy}
                style={[styles.input, { color: theme.text, backgroundColor: theme.backgroundElement }]}
              />
              <Pressable
                onPress={send}
                disabled={!canSend}
                accessibilityLabel="发送"
                accessibilityRole="button"
                style={[styles.sendBtn, { backgroundColor: canSend ? Brand.primary : theme.muted }]}
              >
                <Ionicons name="arrow-up" size={20} color="#fff" />
              </Pressable>
            </View>
        </View>
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  frame: { flex: 1, width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.two,
  },
  headerTitle: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    marginHorizontal: Spacing.four,
    marginBottom: Spacing.two,
    padding: Spacing.three,
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  flex1: { flex: 1 },
  messages: { paddingHorizontal: Spacing.four, paddingVertical: Spacing.three, gap: Spacing.three },
  bubble: {
    maxWidth: '86%',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
    borderRadius: Radius.lg,
  },
  userBubble: { alignSelf: 'flex-end', borderBottomRightRadius: Radius.sm },
  aiBubble: { alignSelf: 'flex-start', borderBottomLeftRadius: Radius.sm, borderWidth: StyleSheet.hairlineWidth },
  userText: { color: '#fff' },
  activityLine: { marginBottom: 4 },
  undoBar: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: Spacing.two,
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.two,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: 120,
    borderRadius: Radius.lg,
    paddingHorizontal: Spacing.three,
    paddingTop: Platform.OS === 'ios' ? 12 : 8,
    paddingBottom: Platform.OS === 'ios' ? 12 : 8,
    fontSize: 16,
  },
  sendBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
