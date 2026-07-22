/**
 * 仓储层。业务逻辑写在 JsonRepository(基于一个 KeyValueStore 抽象),
 * 内存实现用于测试/CLI;生产用 AsyncStorage 实现(见 src/services/)。
 */
import type { ChatMessage } from './analyzer';
import type { Entitlement } from './entitlement';
import { edgePairKey } from './insights';
import {
  DEFAULT_SETTINGS,
  type EdgeInsight,
  type Entry,
  type ExportBundle,
  SCHEMA_VERSION,
  type Settings,
  type Theme,
} from './models';
import {
  coerceEntitlement,
  sanitizeChatMessages,
  sanitizeEdgeInsights,
  sanitizeEntries,
  sanitizeThemes,
} from './sanitize';
import { deriveThemes, syncThemes } from './themes';

export interface KeyValueStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

export const KEYS = {
  entries: 'dp:entries',
  themes: 'dp:themes',
  edgeInsights: 'dp:edge_insights',
  chat: 'dp:chat',
  settings: 'dp:settings',
  entitlement: 'dp:entitlement',
  schemaVersion: 'dp:schemaVersion',
} as const;

/** 聊天记录只留最近这么多条,防长期膨胀。 */
const CHAT_MAX = 100;

export type ImportMode = 'merge' | 'replace';

export interface Repository {
  getEntries(): Promise<Entry[]>;
  getEntry(id: string): Promise<Entry | null>;
  getEntriesByDate(date: string): Promise<Entry[]>;
  /** upsert:按 id 覆盖或新增,自动维护 updatedAt 与排序。 */
  saveEntry(entry: Entry): Promise<void>;
  deleteEntry(id: string): Promise<void>;
  getSettings(): Promise<Settings>;
  saveSettings(patch: Partial<Settings>): Promise<Settings>;
  /** 读会员权益(从未落库返回免费默认)。 */
  getEntitlement(): Promise<Entitlement>;
  /** 整体写入权益(购买/恢复/开发重置后调用)。 */
  writeEntitlement(ent: Entitlement): Promise<void>;
  /** 读全部主题;若从未落库(v1 老数据)则从既有 entries 懒迁移回填。 */
  getThemes(): Promise<Theme[]>;
  /** 整体写入主题集合(保存链路 syncThemes 后调用)。 */
  writeThemes(themes: Theme[]): Promise<void>;
  /** upsert 单个主题(手动编辑预留)。 */
  saveTheme(theme: Theme): Promise<void>;
  deleteTheme(id: string): Promise<void>;
  /** 读全部连接解读(从未落库返回空)。 */
  getEdgeInsights(): Promise<EdgeInsight[]>;
  /** 整体写入连接解读集合。 */
  writeEdgeInsights(insights: EdgeInsight[]): Promise<void>;
  /** upsert 单条连接解读(按规范序主题对覆盖或新增)。 */
  saveEdgeInsight(insight: EdgeInsight): Promise<void>;
  /** 读教练对话记录(从未落库返回空)。 */
  getChat(): Promise<ChatMessage[]>;
  /** 整体写入对话记录(只留最近 CHAT_MAX 条)。 */
  saveChat(messages: ChatMessage[]): Promise<void>;
  /** 清空对话记录(「新对话」)。 */
  clearChat(): Promise<void>;
  clearAll(): Promise<void>;
  exportAll(): Promise<ExportBundle>;
  importAll(bundle: ExportBundle, mode: ImportMode): Promise<void>;
}

export class JsonRepository implements Repository {
  constructor(private readonly store: KeyValueStore) {}

  private async readEntries(): Promise<Entry[]> {
    const raw = await this.store.get(KEYS.entries);
    if (!raw) return [];
    try {
      // 清洗:即使存储被外部损坏,也保证下游永不因畸形数据崩溃(自愈)
      return sanitizeEntries(JSON.parse(raw));
    } catch {
      return [];
    }
  }

  private async writeEntries(entries: Entry[]): Promise<void> {
    entries.sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
    await this.store.set(KEYS.entries, JSON.stringify(entries));
    await this.store.set(KEYS.schemaVersion, String(SCHEMA_VERSION)); // 落地版本,便于将来迁移
  }

  async getEntries(): Promise<Entry[]> {
    return this.readEntries();
  }

  async getEntry(id: string): Promise<Entry | null> {
    const entries = await this.readEntries();
    return entries.find((e) => e.id === id) ?? null;
  }

  async getEntriesByDate(date: string): Promise<Entry[]> {
    const entries = await this.readEntries();
    return entries.filter((e) => e.date === date);
  }

  async saveEntry(entry: Entry): Promise<void> {
    const entries = await this.readEntries();
    const idx = entries.findIndex((e) => e.id === entry.id);
    const next = { ...entry, updatedAt: new Date().toISOString() };
    if (idx >= 0) entries[idx] = next;
    else entries.push(next);
    await this.writeEntries(entries);
  }

  async deleteEntry(id: string): Promise<void> {
    const entries = await this.readEntries();
    await this.writeEntries(entries.filter((e) => e.id !== id));
  }

  private async readThemes(): Promise<Theme[] | null> {
    const raw = await this.store.get(KEYS.themes);
    if (!raw) return null; // null = 从未落库(区别于「落库过但为空」)
    try {
      return sanitizeThemes(JSON.parse(raw));
    } catch {
      return [];
    }
  }

  async writeThemes(themes: Theme[]): Promise<void> {
    await this.store.set(KEYS.themes, JSON.stringify(themes));
    await this.store.set(KEYS.schemaVersion, String(SCHEMA_VERSION));
  }

  async getThemes(): Promise<Theme[]> {
    const stored = await this.readThemes();
    if (stored) return stored;
    // 懒迁移(v1→v2):从未落库过主题 → 从既有 entries 一次性回填并写入。
    const entries = await this.readEntries();
    if (entries.length === 0) return [];
    const themes = deriveThemes(entries, new Date().toISOString());
    await this.writeThemes(themes);
    return themes;
  }

  async saveTheme(theme: Theme): Promise<void> {
    const themes = await this.getThemes();
    const idx = themes.findIndex((t) => t.id === theme.id);
    const next = { ...theme, updatedAt: new Date().toISOString() };
    if (idx >= 0) themes[idx] = next;
    else themes.push(next);
    await this.writeThemes(themes);
  }

  async deleteTheme(id: string): Promise<void> {
    const themes = await this.getThemes();
    await this.writeThemes(themes.filter((t) => t.id !== id));
  }

  async getEdgeInsights(): Promise<EdgeInsight[]> {
    const raw = await this.store.get(KEYS.edgeInsights);
    if (!raw) return []; // 从未落库 → 空(无迁移,解读是按需生成的)
    try {
      return sanitizeEdgeInsights(JSON.parse(raw));
    } catch {
      return [];
    }
  }

  async writeEdgeInsights(insights: EdgeInsight[]): Promise<void> {
    await this.store.set(KEYS.edgeInsights, JSON.stringify(insights));
    await this.store.set(KEYS.schemaVersion, String(SCHEMA_VERSION));
  }

  async saveEdgeInsight(insight: EdgeInsight): Promise<void> {
    const list = await this.getEdgeInsights();
    const key = edgePairKey(insight.aId, insight.bId);
    const idx = list.findIndex((i) => edgePairKey(i.aId, i.bId) === key);
    const next = { ...insight, updatedAt: new Date().toISOString() };
    if (idx >= 0) list[idx] = next;
    else list.push(next);
    await this.writeEdgeInsights(list);
  }

  async getChat(): Promise<ChatMessage[]> {
    const raw = await this.store.get(KEYS.chat);
    if (!raw) return [];
    try {
      return sanitizeChatMessages(JSON.parse(raw));
    } catch {
      return [];
    }
  }

  async saveChat(messages: ChatMessage[]): Promise<void> {
    const trimmed = messages.slice(-CHAT_MAX); // 只留最近 CHAT_MAX 条
    await this.store.set(KEYS.chat, JSON.stringify(trimmed));
  }

  async clearChat(): Promise<void> {
    await this.store.remove(KEYS.chat);
  }

  async getSettings(): Promise<Settings> {
    const raw = await this.store.get(KEYS.settings);
    if (!raw) return { ...DEFAULT_SETTINGS };
    try {
      return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>) };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  async saveSettings(patch: Partial<Settings>): Promise<Settings> {
    const current = await this.getSettings();
    const next: Settings = {
      ...current,
      ...patch,
      reminder: { ...current.reminder, ...(patch.reminder ?? {}) },
    };
    await this.store.set(KEYS.settings, JSON.stringify(next));
    return next;
  }

  async getEntitlement(): Promise<Entitlement> {
    const raw = await this.store.get(KEYS.entitlement);
    if (!raw) return coerceEntitlement(null); // 从未落库 → 免费默认
    try {
      return coerceEntitlement(JSON.parse(raw));
    } catch {
      return coerceEntitlement(null);
    }
  }

  async writeEntitlement(ent: Entitlement): Promise<void> {
    await this.store.set(KEYS.entitlement, JSON.stringify(ent));
    await this.store.set(KEYS.schemaVersion, String(SCHEMA_VERSION));
  }

  async clearAll(): Promise<void> {
    await this.store.remove(KEYS.entries);
    await this.store.remove(KEYS.themes);
    await this.store.remove(KEYS.edgeInsights);
    await this.store.remove(KEYS.chat);
    await this.store.remove(KEYS.settings);
    await this.store.remove(KEYS.schemaVersion);
    // 注意:不清 dp:entitlement——合法购买应在「清空数据」后存活,恢复走商店而非数据。
  }

  async exportAll(): Promise<ExportBundle> {
    return {
      schemaVersion: SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      entries: await this.readEntries(),
      settings: await this.getSettings(),
      themes: await this.getThemes(),
      edgeInsights: await this.getEdgeInsights(),
    };
  }

  /** 剪除悬空解读:两端主题 id 都还在的才保留(主题被删/合并后避免残留)。 */
  private pruneEdgeInsights(insights: EdgeInsight[], themes: Theme[]): EdgeInsight[] {
    const ids = new Set(themes.map((t) => t.id));
    return insights.filter((i) => ids.has(i.aId) && ids.has(i.bId));
  }

  async importAll(bundle: ExportBundle, mode: ImportMode): Promise<void> {
    const incoming = sanitizeEntries(bundle.entries); // 清洗,拒绝畸形条目
    const now = new Date().toISOString();
    // bundle 里的主题作为「身份种子」(保留其稳定 id / AI 补充的别名);老文件无此字段。
    const seedThemes = sanitizeThemes(bundle.themes ?? []);

    const seedInsights = sanitizeEdgeInsights(bundle.edgeInsights ?? []);

    if (mode === 'replace') {
      await this.writeEntries(incoming);
      // replace 语义:设置整体替换(缺失字段用默认补齐),而非合并到现有设置
      await this.store.set(
        KEYS.settings,
        JSON.stringify({ ...DEFAULT_SETTINGS, ...(bundle.settings ?? {}) }),
      );
      // 主题从导入后的 entries 重算,身份沿用 bundle 种子(老文件无种子=纯回填)
      const nextThemes = syncThemes(incoming, seedThemes, now);
      await this.writeThemes(nextThemes);
      await this.writeEdgeInsights(this.pruneEdgeInsights(seedInsights, nextThemes));
    } else {
      const existing = await this.readEntries();
      const byId = new Map(existing.map((e) => [e.id, e] as const));
      for (const e of incoming) {
        const prev = byId.get(e.id);
        // 同 id 取 updatedAt 较新者,避免旧备份悄悄覆盖更新过的记录
        if (!prev || e.updatedAt >= prev.updatedAt) byId.set(e.id, e);
      }
      const mergedEntries = [...byId.values()];
      await this.writeEntries(mergedEntries);
      if (bundle.settings) await this.saveSettings(bundle.settings);
      // 主题身份种子 = 现有主题 ∪ bundle 主题(同 id 取新);统计按合并后的 entries 重算
      const existingThemes = await this.getThemes();
      const themeById = new Map(existingThemes.map((t) => [t.id, t] as const));
      for (const t of seedThemes) {
        const prev = themeById.get(t.id);
        if (!prev || t.updatedAt >= prev.updatedAt) themeById.set(t.id, t);
      }
      const nextThemes = syncThemes(mergedEntries, [...themeById.values()], now);
      await this.writeThemes(nextThemes);
      // 解读合并:现有 ∪ bundle(同主题对取新),再剪除悬空
      const existingInsights = await this.getEdgeInsights();
      const insightByKey = new Map(existingInsights.map((i) => [edgePairKey(i.aId, i.bId), i]));
      for (const i of seedInsights) {
        const k = edgePairKey(i.aId, i.bId);
        const prev = insightByKey.get(k);
        if (!prev || i.updatedAt >= prev.updatedAt) insightByKey.set(k, i);
      }
      await this.writeEdgeInsights(
        this.pruneEdgeInsights([...insightByKey.values()], nextThemes),
      );
    }
  }
}

/** 内存 KV(测试/CLI)。 */
export class MemoryKeyValueStore implements KeyValueStore {
  private map = new Map<string, string>();
  async get(key: string): Promise<string | null> {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  async set(key: string, value: string): Promise<void> {
    this.map.set(key, value);
  }
  async remove(key: string): Promise<void> {
    this.map.delete(key);
  }
}

export function createInMemoryRepository(): Repository {
  return new JsonRepository(new MemoryKeyValueStore());
}
