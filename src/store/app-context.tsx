/**
 * 应用数据上下文:加载 entries/settings/apiKey,派生 dailyLogs/streak,暴露动作给屏幕。
 * 所有屏幕通过 useApp() 取数据,不直接碰 repository/analyzer。
 */
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';

import type {
  AnalyzeInput,
  ChatContext,
  ChatMessage,
  GuidedAnswer,
  ReviewResult,
} from '@/core/analyzer';
import { type AnalyzeOutcome, buildEntry } from '@/core/analyzer-service';
import { buildDailyLogs, categoryTotals } from '@/core/aggregate';
import {
  CoachAgent,
  type CoachEvent,
  type CoachRunOutput,
  type ToolExecutor,
} from '@/core/coach-agent';
import { type QueryPeriod, queryProgressSummary } from '@/core/coach-query';
import { COACH_TOOLS } from '@/core/coach-tools';
import { findThemeByName, mergeThemes, renameTheme } from '@/core/theme-organize';
import type { BillingProvider, PurchaseResult } from '@/core/billing';
import { dateKey, describeNow, startOfMonth, startOfWeek } from '@/core/date';
import {
  canUse as canUseFeatureCore,
  type Entitlement,
  type Feature,
  FREE_ENTITLEMENT,
  isPro as isProCore,
  type PlanId,
  toFree,
} from '@/core/entitlement';
import { growthDelta } from '@/core/graph';
import { coOccurrencesOf } from '@/core/insights';
import {
  type CategoryKey,
  categoryOf,
  type DailyLog,
  DEFAULT_SETTINGS,
  type EdgeInsight,
  type Entry,
  type EntrySource,
  type ExportBundle,
  type Mood,
  type Settings,
  type Streak,
  type Theme,
} from '@/core/models';
import type { ImportMode } from '@/core/repository';
import { streakFromEntries } from '@/core/streak';
import { findUnthemedTags, syncThemes, themesForEntry } from '@/core/themes';
import { createAnalyzerService } from '@/services/analyzer';
import { createBillingProvider } from '@/services/billing';
import { createCoachCaller } from '@/services/coach';
import { getApiKey, setApiKey as persistApiKey } from '@/services/secure-key';
import { createRepository } from '@/services/storage';

const repo = createRepository();

export type SaveEntryParams = {
  rawText: string;
  result: AnalyzeOutcome['result'];
  analyzedBy: AnalyzeOutcome['analyzedBy'];
  date?: string;
  source?: EntrySource;
  mood?: Mood;
  id?: string;
};

/** 保存后回给 UI 的成长反馈:这次触达了哪些主题、成长地图长大了多少。 */
export type SaveResult = {
  entry: Entry;
  touchedThemes: Theme[]; // 本次记录喂养的主题(去重,按序)
  newThemeCount: number; // 新长出的星点数
  newLinkCount: number; // 新连起的联系数
};

type AppContextValue = {
  ready: boolean;
  entries: Entry[];
  settings: Settings;
  apiKey: string | null;
  hasApiKey: boolean;
  usingAI: boolean;
  today: string;
  dailyLogs: DailyLog[];
  logsByDate: Map<string, DailyLog>;
  todayEntries: Entry[];
  streak: Streak;
  themes: Theme[];
  /** 已落库的连接解读(主题对 → 一段解读),UI 用 findEdgeInsight 查缓存。 */
  edgeInsights: EdgeInsight[];
  /** 没进离线同义词表、仍自成主题的新词数(用于星图「精炼主题」入口)。 */
  unthemedCount: number;
  /** 当前会员权益(落库,含到期时间)。 */
  entitlement: Entitlement;
  /** Pro 是否生效(含到期判断,按当前时刻现算)。 */
  isPro: boolean;
  /** 某付费能力当前是否可用(四道墙都=isPro)。 */
  canUseFeature: (feature: Feature) => boolean;

  analyze: (input: AnalyzeInput) => Promise<AnalyzeOutcome>;
  saveAnalyzedEntry: (params: SaveEntryParams) => Promise<SaveResult>;
  deleteEntry: (id: string) => Promise<void>;
  /** 用主题快照还原(教练整理操作的撤销)。 */
  restoreThemes: (snapshot: Theme[]) => Promise<void>;
  updateSettings: (patch: Partial<Settings>) => Promise<void>;
  updateApiKey: (key: string | null) => Promise<void>;
  guidedQuestions: () => Promise<string[]>;
  compileGuided: (answers: GuidedAnswer[]) => Promise<AnalyzeOutcome>;
  /** AI 保守精炼:把新词并入已有主题,返回并入的数量。无 key 时为 0。 */
  refineThemes: () => Promise<number>;
  /** 解读两主题的联系(按需生成、落库缓存);离线走确定性兜底。返回解读文本。 */
  explainConnection: (aId: string, bId: string) => Promise<string>;
  review: (period: 'week' | 'month') => Promise<ReviewResult>;
  chat: (messages: ChatMessage[]) => Promise<string>;
  /** 教练 Agent:模型自主读写记录(saveProgress 真落库 / queryRecords 结构化查询)。onEvent 供 UI 流式渲染。 */
  coach: (messages: ChatMessage[], onEvent?: (e: CoachEvent) => void) => Promise<CoachRunOutput>;
  /** 教练对话持久化(单线程):读取 / 保存 / 清空(「新对话」)。 */
  getChatHistory: () => Promise<ChatMessage[]>;
  persistChatHistory: (messages: ChatMessage[]) => Promise<void>;
  clearChatHistory: () => Promise<void>;
  exportData: () => Promise<ExportBundle>;
  importData: (bundle: ExportBundle, mode: ImportMode) => Promise<void>;
  clearAllData: () => Promise<void>;
  /** 购买某档会员;成功即落库并生效。 */
  purchase: (planId: PlanId) => Promise<PurchaseResult>;
  /** 恢复购买(换机/重装)。 */
  restorePurchase: () => Promise<PurchaseResult>;
  /** 开发用:重置为免费(便于反复测撞墙)。仅 __DEV__ 暴露入口。 */
  resetEntitlement: () => Promise<void>;
  reload: () => Promise<void>;
};

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [themes, setThemes] = useState<Theme[]>([]);
  const [edgeInsights, setEdgeInsights] = useState<EdgeInsight[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [entitlement, setEntitlement] = useState<Entitlement>(FREE_ENTITLEMENT);
  const [apiKey, setApiKeyState] = useState<string | null>(null);

  const today = dateKey();

  const analyzer = useMemo(() => createAnalyzerService(apiKey, settings), [apiKey, settings]);
  const billing = useMemo<BillingProvider>(() => createBillingProvider(), []);

  const reload = useCallback(async () => {
    try {
      const [e, s, t, ins, ent] = await Promise.all([
        repo.getEntries(),
        repo.getSettings(),
        repo.getThemes(), // 首次读取会懒迁移回填 v1 老数据
        repo.getEdgeInsights(),
        repo.getEntitlement(),
      ]);
      setEntries(e);
      setThemes(t);
      setEdgeInsights(ins);
      setSettings(s);
      setEntitlement(ent);
      setApiKeyState(await getApiKey(s.aiProvider)); // 取当前供应商的 key
    } finally {
      setReady(true); // 即使读取出错也别让启动卡死
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  // 切换供应商后,加载该供应商各自保存的 key(各供应商 key 互不覆盖)
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    void getApiKey(settings.aiProvider).then((k) => {
      if (!cancelled) setApiKeyState(k);
    });
    return () => {
      cancelled = true;
    };
  }, [settings.aiProvider, ready]);

  const dailyLogs = useMemo(() => buildDailyLogs(entries), [entries]);
  const logsByDate = useMemo(() => new Map(dailyLogs.map((l) => [l.date, l])), [dailyLogs]);
  const todayEntries = useMemo(() => entries.filter((e) => e.date === today), [entries, today]);
  const streak = useMemo(() => streakFromEntries(entries, today), [entries, today]);
  const unthemedCount = useMemo(() => findUnthemedTags(entries, themes).length, [entries, themes]);

  const analyze = useCallback((input: AnalyzeInput) => analyzer.analyze(input), [analyzer]);

  // 保存/删除后:离线把标签归一到主题并落库(确定性、零 AI、毫秒级)。
  const resyncThemes = useCallback(async (all: Entry[]) => {
    const existing = await repo.getThemes();
    const next = syncThemes(all, existing, new Date().toISOString());
    await repo.writeThemes(next);
    setThemes(next);
  }, []);

  const saveAnalyzedEntry = useCallback(
    async (params: SaveEntryParams): Promise<SaveResult> => {
      const entry = buildEntry(params);
      await repo.saveEntry(entry);
      const all = await repo.getEntries();
      // 以当前 themes state 作 before 快照(不能用 repo.getThemes——首存时会懒迁移把本次也算进去)
      const prev = themes;
      const next = syncThemes(all, prev, new Date().toISOString());
      await repo.writeThemes(next);
      setEntries(all);
      setThemes(next);
      const before = all.filter((e) => e.id !== entry.id);
      const { newThemes, newLinks } = growthDelta(prev, next, before, all);
      return {
        entry,
        touchedThemes: themesForEntry(entry, next),
        newThemeCount: newThemes,
        newLinkCount: newLinks,
      };
    },
    [themes],
  );

  const deleteEntry = useCallback(
    async (id: string) => {
      await repo.deleteEntry(id);
      const all = await repo.getEntries();
      setEntries(all);
      await resyncThemes(all);
    },
    [resyncThemes],
  );

  // 教练整理操作的撤销:用操作前的主题快照整体还原(合并不可逆,快照是唯一正确撤销)。
  const restoreThemes = useCallback(async (snapshot: Theme[]) => {
    await repo.writeThemes(snapshot);
    setThemes(snapshot);
  }, []);

  const updateSettings = useCallback(async (patch: Partial<Settings>) => {
    const next = await repo.saveSettings(patch);
    setSettings(next);
  }, []);

  const updateApiKey = useCallback(
    async (key: string | null) => {
      await persistApiKey(settings.aiProvider, key); // 存到当前供应商的槽
      setApiKeyState(key?.trim() || null);
    },
    [settings.aiProvider],
  );

  const guidedQuestions = useCallback(() => {
    const recentSummaries = entries.slice(-5).map((e) => e.analysis.summary);
    return analyzer.guidedQuestions({ date: today, recentSummaries });
  }, [analyzer, entries, today]);

  const compileGuided = useCallback(
    (answers: GuidedAnswer[]) => analyzer.compileGuided({ date: today, answers }),
    [analyzer, today],
  );

  // AI 保守精炼:把没进离线表的新词并入已有主题(仅同义/变体);无 key → heuristic 返回空。
  const refineThemes = useCallback(async (): Promise<number> => {
    const newTags = findUnthemedTags(entries, themes);
    if (newTags.length === 0) return 0;
    const { merges } = await analyzer.refineThemes({
      newTags,
      existingThemes: themes.map((t) => ({ id: t.id, canonicalName: t.canonicalName })),
    });
    if (merges.length === 0) return 0;
    const byId = new Map(themes.map((t) => [t.id, { ...t, aliases: [...t.aliases] }]));
    for (const m of merges) {
      const t = byId.get(m.themeId);
      if (t && !t.aliases.includes(m.tag)) {
        t.aliases.push(m.tag);
        t.source = 'ai';
      }
    }
    const next = syncThemes(entries, [...byId.values()], new Date().toISOString());
    await repo.writeThemes(next);
    setThemes(next);
    return merges.length;
  }, [analyzer, entries, themes]);

  // 按需解读两主题的联系:取真实共现证据 → 调 analyzer(离线走确定性兜底)→ 落库缓存。
  const explainConnection = useCallback(
    async (id1: string, id2: string): Promise<string> => {
      const themeA = themes.find((t) => t.id === id1);
      const themeB = themes.find((t) => t.id === id2);
      if (!themeA || !themeB) throw new Error('找不到主题');
      const occ = coOccurrencesOf(entries, themeA, themeB);
      const { text } = await analyzer.explainConnection({
        themeA: themeA.canonicalName,
        themeB: themeB.canonicalName,
        evidence: occ.slice(0, 8), // 只截断喂 AI 的证据;basis 用完整长度
      });
      const [aId, bId] = id1 < id2 ? [id1, id2] : [id2, id1]; // 规范序落库
      const now = new Date().toISOString();
      const insight: EdgeInsight = {
        aId,
        bId,
        text,
        basis: occ.length, // 与详情页判过时同源(coOccurrencesOf 长度),不受 slice(8) 影响
        source: analyzer.usingAI ? 'ai' : 'heuristic',
        createdAt: now,
        updatedAt: now,
      };
      await repo.saveEdgeInsight(insight);
      setEdgeInsights(await repo.getEdgeInsights());
      return text;
    },
    [analyzer, entries, themes],
  );

  const review = useCallback(
    async (period: 'week' | 'month'): Promise<ReviewResult> => {
      const start = period === 'week' ? startOfWeek(today) : startOfMonth(today);
      const logs = dailyLogs.filter((l) => l.date >= start && l.date <= today);
      return analyzer.review({ period, rangeLabel: `${start} ~ ${today}`, logs });
    },
    [analyzer, dailyLogs, today],
  );

  const chat = useCallback(
    (messages: ChatMessage[]): Promise<string> => {
      // 注入个人语境:连续天数 + 最常进步方向 + 最近几条小结,让教练基于真实记录聊
      const totals = categoryTotals(entries);
      const topCategories = (Object.keys(totals) as CategoryKey[])
        .filter((k) => totals[k] > 0)
        .sort((a, b) => totals[b] - totals[a])
        .slice(0, 3)
        .map((k) => categoryOf(k).label);
      const recentSummaries = entries
        .slice(-6)
        .map((e) => e.analysis.summary)
        .filter(Boolean);
      return analyzer.chat({
        messages: messages.slice(-12), // 只带最近 12 轮,控制 token
        context: { streakCurrent: streak.current, recentSummaries, topCategories },
      });
    },
    [analyzer, entries, streak],
  );

  // 教练 Agent:模型自主决定读/写记录。写(saveProgress)走真管线落库;读(queryRecords)结构化查询。
  const coach = useCallback(
    async (
      messages: ChatMessage[],
      onEvent?: (e: CoachEvent) => void,
    ): Promise<CoachRunOutput> => {
      const totals = categoryTotals(entries);
      const topCategories = (Object.keys(totals) as CategoryKey[])
        .filter((k) => totals[k] > 0)
        .sort((a, b) => totals[b] - totals[a])
        .slice(0, 3)
        .map((k) => categoryOf(k).label);
      const recentSummaries = entries
        .slice(-6)
        .map((e) => e.analysis.summary)
        .filter(Boolean);
      const context: ChatContext = {
        streakCurrent: streak.current,
        recentSummaries,
        topCategories,
        now: describeNow(), // 注入当前时间,让教练懂「今天/本周」
      };

      const caller = createCoachCaller(apiKey, settings);
      // 没配 AI:退回诚实一句话(与 chat 的降级一致),不跑工具循环
      if (!caller) {
        const text = await analyzer.chat({ messages: messages.slice(-12), context });
        const ev: CoachEvent = { type: 'assistant', text };
        onEvent?.(ev);
        return { finalText: text, events: [ev] };
      }

      const executor: ToolExecutor = {
        async execute(call) {
          if (call.name === 'saveProgress') {
            const text = String((call.args as { text?: string }).text ?? '').trim();
            if (!text) return { ok: false, summary: '没有可记录的内容' };
            const outcome = await analyzer.analyze({ rawText: text, date: today });
            const { entry } = await saveAnalyzedEntry({
              rawText: text,
              result: outcome.result,
              analyzedBy: outcome.analyzedBy,
            });
            const pts = entry.progressPoints.map((p) => p.text).join('、');
            return {
              ok: true,
              summary: `已记录:${pts}(+${entry.analysis.score}分)`,
              data: { entryId: entry.id }, // 供 UI 撤销
            };
          }
          if (call.name === 'renameTheme') {
            const { from, to } = call.args as { from?: string; to?: string };
            const cur = await repo.getThemes(); // 读最新库
            const target = findThemeByName(cur, String(from ?? ''));
            if (!target) return { ok: false, summary: `没找到「${from ?? ''}」这个主题` };
            const res = renameTheme(
              await repo.getEntries(),
              cur,
              target.id,
              String(to ?? ''),
              new Date().toISOString(),
            );
            if (!res.ok) return { ok: false, summary: res.message };
            await repo.writeThemes(res.themes);
            setThemes(res.themes);
            return { ok: true, summary: res.message, data: { themesBefore: cur } }; // 快照供撤销
          }

          if (call.name === 'mergeThemes') {
            const { from, into } = call.args as { from?: string; into?: string };
            const cur = await repo.getThemes();
            const a = findThemeByName(cur, String(from ?? ''));
            const b = findThemeByName(cur, String(into ?? ''));
            if (!a) return { ok: false, summary: `没找到「${from ?? ''}」这个主题` };
            if (!b) return { ok: false, summary: `没找到「${into ?? ''}」这个主题` };
            const res = mergeThemes(await repo.getEntries(), cur, a.id, b.id, new Date().toISOString());
            if (!res.ok) return { ok: false, summary: res.message };
            await repo.writeThemes(res.themes);
            setThemes(res.themes);
            return { ok: true, summary: res.message, data: { themesBefore: cur } };
          }

          // queryRecords:读 repo 最新数据(含本轮刚写入的),结构化查询
          const { period, theme } = call.args as { period?: QueryPeriod; theme?: string };
          const all = await repo.getEntries();
          return { ok: true, summary: queryProgressSummary(all, { period, theme }, today) };
        },
      };

      const agent = new CoachAgent({ caller, executor, tools: COACH_TOOLS });
      return agent.run({ messages: messages.slice(-24), context }, onEvent);
    },
    [analyzer, apiKey, settings, entries, streak, saveAnalyzedEntry, today],
  );

  // 教练对话持久化:薄转发 repo,不进全局 state(聊天页自管 UI state)
  const getChatHistory = useCallback(() => repo.getChat(), []);
  const persistChatHistory = useCallback((messages: ChatMessage[]) => repo.saveChat(messages), []);
  const clearChatHistory = useCallback(() => repo.clearChat(), []);

  const exportData = useCallback(() => repo.exportAll(), []);

  const importData = useCallback(
    async (bundle: ExportBundle, mode: ImportMode) => {
      await repo.importAll(bundle, mode);
      await reload();
    },
    [reload],
  );

  const clearAllData = useCallback(async () => {
    await repo.clearAll();
    await reload();
  }, [reload]);

  // 权益判定按「当前时刻」现算(含到期);entitlement 变化时重算。
  const isPro = useMemo(() => isProCore(entitlement, new Date().toISOString()), [entitlement]);
  const canUseFeature = useCallback(
    (feature: Feature) => canUseFeatureCore(feature, entitlement, new Date().toISOString()),
    [entitlement],
  );

  const purchase = useCallback(
    async (planId: PlanId): Promise<PurchaseResult> => {
      const res = await billing.purchase(planId);
      if (res.ok && res.entitlement) {
        await repo.writeEntitlement(res.entitlement);
        setEntitlement(res.entitlement);
      }
      return res;
    },
    [billing],
  );

  const restorePurchase = useCallback(async (): Promise<PurchaseResult> => {
    const res = await billing.restore();
    if (res.ok && res.entitlement) {
      await repo.writeEntitlement(res.entitlement);
      setEntitlement(res.entitlement);
    }
    return res;
  }, [billing]);

  const resetEntitlement = useCallback(async () => {
    const free = toFree(new Date().toISOString());
    await repo.writeEntitlement(free);
    setEntitlement(free);
  }, []);

  const value = useMemo<AppContextValue>(
    () => ({
      ready,
      entries,
      settings,
      apiKey,
      hasApiKey: apiKey !== null,
      usingAI: analyzer.usingAI,
      today,
      dailyLogs,
      logsByDate,
      todayEntries,
      streak,
      themes,
      edgeInsights,
      unthemedCount,
      entitlement,
      isPro,
      canUseFeature,
      analyze,
      saveAnalyzedEntry,
      deleteEntry,
      restoreThemes,
      updateSettings,
      updateApiKey,
      guidedQuestions,
      compileGuided,
      refineThemes,
      explainConnection,
      review,
      chat,
      coach,
      getChatHistory,
      persistChatHistory,
      clearChatHistory,
      exportData,
      importData,
      clearAllData,
      purchase,
      restorePurchase,
      resetEntitlement,
      reload,
    }),
    [
      ready,
      entries,
      settings,
      apiKey,
      analyzer,
      today,
      dailyLogs,
      logsByDate,
      todayEntries,
      streak,
      themes,
      edgeInsights,
      unthemedCount,
      entitlement,
      isPro,
      canUseFeature,
      analyze,
      saveAnalyzedEntry,
      deleteEntry,
      restoreThemes,
      updateSettings,
      updateApiKey,
      guidedQuestions,
      compileGuided,
      refineThemes,
      explainConnection,
      review,
      chat,
      coach,
      getChatHistory,
      persistChatHistory,
      clearChatHistory,
      exportData,
      importData,
      clearAllData,
      purchase,
      restorePurchase,
      resetEntitlement,
      reload,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp 必须在 <AppProvider> 内使用');
  return ctx;
}
