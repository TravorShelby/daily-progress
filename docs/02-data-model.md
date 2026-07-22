# 02 · 数据模型 / 算法

> 这是 `src/core/models.ts` 的权威说明。类型以本文件为准,代码须与此一致。

## 实体

### Category(进步分类 · 固定枚举)
用于可视化与标签。8 类,每类有 emoji / 颜色 / 中文名:

| key | 中文 | emoji | 说明 |
|---|---|---|---|
| `learning` | 学习成长 | 📚 | 读书、学技能、弄懂一个概念 |
| `health` | 健康运动 | 💪 | 运动、早睡、饮食、身体变好 |
| `work` | 工作事业 | 💼 | 完成任务、推进项目、职业进展 |
| `relationship` | 人际情感 | 🤝 | 对人好、沟通、陪伴、被温暖 |
| `mindset` | 心态情绪 | 🌿 | 情绪调节、想通一件事、撑过难处 |
| `habit` | 习惯自律 | ⏰ | 坚持、戒掉、规律、自律 |
| `creativity` | 创造表达 | 🎨 | 写作、做东西、表达、创意 |
| `life` | 生活其他 | ✨ | 收拾、理财、尝试新事物等其他 |

`life` 是兜底类。定义在 `core/models.ts` 的 `CATEGORIES` 常量(数组,保序)。

### ProgressPoint(进步点)
AI 或启发式从一段文字里提炼出的**一条**离散、具体的进步:

```ts
type ProgressPoint = {
  id: string;
  text: string;            // 凝练后的陈述,如「读完《活出意义来》第三章」
  category: CategoryKey;
  magnitude: 1 | 2 | 3;    // 1 小 / 2 中 / 3 显著(影响计分)
  tags: string[];          // 自由标签,如 ["阅读","坚持"]
};
```

### Entry(一条记录)
用户一次记录(一天可有多条:如早晚各一次):

```ts
type Entry = {
  id: string;
  date: string;            // 本地 YYYY-MM-DD,归属的「那一天」
  createdAt: string;       // ISO
  updatedAt: string;       // ISO
  rawText: string;         // 用户原话(自由文字)
  source: 'freeText' | 'guided';
  mood?: 1 | 2 | 3 | 4 | 5;
  progressPoints: ProgressPoint[];
  analysis: EntryAnalysis;
  analyzedBy: 'claude' | 'deepseek' | 'custom' | 'heuristic'; // 真·AI 三种 + 本地兜底
};

type EntryAnalysis = {
  summary: string;         // 一句话提炼
  encouragement: string;   // 温暖、具体、不浮夸的鼓励
  highlight?: string;      // 当天最亮的一点
  score: number;           // 0-100 进步分(由 scoring.ts 确定性计算)
};
```

### DailyLog(按天聚合 · 计算得出,不单独存)
```ts
type DailyLog = {
  date: string;
  entries: Entry[];
  score: number;                       // 当天进步分(见算法)
  pointCount: number;
  categoryCounts: Record<CategoryKey, number>;
};
```

### Streak(连续天数 · 计算得出)
```ts
type Streak = { current: number; longest: number; lastActiveDate: string | null };
```

### Theme(主题 · 成长 Wiki 的稳定节点 · **落库持久化**)
把零散标签(跑步/晨跑/夜跑)归并后的稳定概念,是「成长 Wiki / 星图」的节点。
```ts
type ThemeSource = 'alias' | 'ai' | 'manual';   // 别名来源:同义词表 / AI 归并 / 手动(预留)
type Theme = {
  id: string;            // 稳定 id(内容派生:t_<hash(canonicalName)>),一经创建永不变
  canonicalName: string; // 规范展示名,如「跑步」「读书」
  aliases: string[];     // 归入此主题的所有原始标签/变体(含规范名),去重有序 —— 单一事实源
  category: CategoryKey; // 多数票类别(上色),随重算更新
  count: number;         // 携带此主题的标签出现次数(对齐旧 GraphNode.weight)
  days: number;          // 出现过的不同日期数(衡量「坚持」)
  firstDate: string; lastDate: string;
  source: ThemeSource;   // 该主题别名「最后一次扩充」的来源
  createdAt: string; updatedAt: string;
};
```
**两层归并(见 `core/themes.ts` + `core/theme-aliases.ts`)**:
1. **离线确定性**:同义词表把变体归到规范名,零 AI、无 key 可用、可单测。保存时即时归一。
2. **AI 保守精炼**(后续):把没进表的新词补并到**已有**主题,不建抽象概念、可回退。

**关键不变量**:统计字段(count/days/first/last/category)由 `syncThemes(entries, existing, now)`
从 entries **全量重算**(不漂移);身份字段(id/aliases/source/createdAt)**跨重算保留**。
「标签→主题」映射不单独落库——`aliases` 即事实源,运行时用 `buildTagIndex` 反查。

### EdgeInsight(连接解读 · 星图「边」的意义 · **落库缓存**)
对「两个主题为什么常一起出现、你在形成什么模式」的一段解读。**按需生成、落库缓存**——
点开某条联系才生成一次,之后直接读缓存不重算(对齐主题模型铁律)。见 `core/insights.ts`。
```ts
type EdgeInsightSource = 'ai' | 'heuristic'; // 真·AI 生成 / 离线确定性兜底
type EdgeInsight = {
  aId: string; bId: string; // 主题 id,规范序 aId < bId(与 graph.ts edgeKey 一致,便于稳定查缓存)
  text: string;             // 解读正文(2-3 句)
  basis: number;            // 生成时的共现次数;之后共现明显增长(≥3)可提示「重新解读」
  source: EdgeInsightSource;
  createdAt: string; updatedAt: string;
};
```
**生成链路**:UI 点「解读这条联系」→ `app-context.explainConnection(aId,bId)` 取真实共现证据
(`coOccurrencesOf`,裁最近 ~8 条)→ `analyzer.explainConnection`(claude tool / openai JSON /
**heuristic 确定性兜底**)→ 落库 `saveEdgeInsight`。**无 key 也「有话说」**:heuristic 用
`describeConnection` 基于真实证据拼一段确定性文字(不留白)。
**悬空剪除**:主题被删/合并致 id 失效时,导入剪除、运行时 `findEdgeInsight` 查不中即当作没有。

### Entitlement(会员权益 · 付费墙判定 · **落库、不进导出**)
当前会员档位与到期。**独立落库 `dp:entitlement`**(权益不是偏好,不塞进 Settings),经 sanitize
清洗(权益敏感,畸形即降级免费)。判定纯函数在 `core/entitlement.ts`,不生成时间——`now` 由
service/store 注入,只做字符串比较。见 [06-membership-strategy.md](./06-membership-strategy.md) §9。
```ts
type Tier = 'free' | 'pro';
type EntitlementSource = 'none' | 'purchase' | 'promo' | 'dev'; // 免费/内购/兑换/开发解锁
type Entitlement = {
  tier: Tier;
  source: EntitlementSource;
  expiresAt: string | null; // ISO 到期;null=永久(免费默认/终身)。isPro = pro 且 expiresAt>now
  updatedAt: string;
};
```
**四道付费墙**(免费层始终保留记录/基础反馈/近 30 天星图):`graphFullHistory`(星图全量历史)、
`connectionInsight`(连接解读)、`deepReview`(深度周/月报告)、`dataExport`(数据导出)——见
`canUse(feature, ent, now)`。**关键:权益绑设备/账号**——`dp:entitlement` **不进导出/导入**、
**不随 clearAll 清除**(合法购买应在清空数据后存活,恢复走商店而非数据文件)。真实支付经
`BillingProvider` 接口(`core/billing.ts` + `services/billing.ts`),现为 DevBillingProvider(购买即
解锁,可离线测),真实内购 RevenueCat 留桩后续接入。

### Settings(独立存储;key 走 SecureStore)
```ts
type AiProvider = 'claude' | 'deepseek' | 'custom';

type Settings = {
  reminder: { enabled: boolean; hour: number; minute: number };
  theme: 'system' | 'light' | 'dark';
  onboarded: boolean;
  aiProvider: AiProvider;  // 当前 AI 供应商,默认 'claude'
  claudeModel: string;     // 默认 'claude-haiku-4-5-20251001'
  deepseekModel: string;   // 默认 'deepseek-chat'(另有 'deepseek-reasoner')
  customBaseUrl: string;   // 自定义:OpenAI 兼容服务 Base URL(空=未配置)
  customModel: string;     // 自定义:模型名(空=未配置)
  // 各供应商的 apiKey 不在这里——存 expo-secure-store,每个供应商各一槽(见下)
};
```

## 存储布局(AsyncStorage)

数据量小(约 1–3 条/天 → 一年约千条),用单一 JSON 文档即可,Repository 封装细节:

- `dp:entries` → `Entry[]`(按 createdAt 升序)
- `dp:themes` → `Theme[]`(主题层;首次读取时若无则由 `deriveThemes(entries)` 懒迁移回填)
- `dp:edge_insights` → `EdgeInsight[]`(连接解读缓存;按需写入,从未落库即空,无迁移)
- `dp:chat` → `ChatMessage[]`(进步教练对话,单线程;只留最近 ~100 条。**不进导出、不受 SCHEMA_VERSION 管辖**;开场白是 UI 常量不落库)
- `dp:settings` → `Settings`
- `dp:entitlement` → `Entitlement`(会员权益;从未落库=免费默认。**不进导出/导入、不随 clearAll 清除**——权益随商店恢复,不随数据走)
- `dp.apiKey.<provider>` → SecureStore(每个供应商各一槽:`dp.apiKey.claude` / `.deepseek` /
  `.custom`,互不覆盖;不进 AsyncStorage,不进导出)。老键名 `dp.claudeApiKey` 读时自动迁移。
- `dp:schemaVersion` → number(迁移用;**v2** 起含主题层,**v3** 起含连接解读,**v4** 起含会员权益。
  v1→v2 为懒迁移:首次读 `dp:themes` 为空时从 `entries` 回填;v2→v3、v3→v4 均无迁移——
  `dp:edge_insights` / `dp:entitlement` 空默认即可)

写入用「读改写」+ 简单防抖。Repository 接口见 `core/repository.ts`,有 `InMemoryRepository`
(测试/CLI)与 `AsyncStorageRepository`(`services/`,生产)。

### 导出/导入
导出为 `{ schemaVersion, exportedAt, entries, settings, themes?, edgeInsights? }` 的 JSON 文件
(通过 expo-file-system + expo-sharing)。导入做 schemaVersion 校验后合并/覆盖;主题按导入后的
entries 全量重算、身份沿用 bundle 种子(v1 老文件无 `themes` 字段时从 entries 回填);连接解读
合并后**剪除悬空**(仅保留两端主题都还在的)。API key 默认**不导出**。

## 算法

### 进步分 scoring(`core/scoring.ts` · 确定性、可解释)

目标手感:**第一个进步点就给明显正反馈**,之后**边际递减**(避免「刷量」),且鼓励**多样性**。

```
totalMagnitude = Σ point.magnitude                  // 各点权重和
distinct       = 不同 category 的个数
raw            = totalMagnitude + 0.6 * distinct
score          = round( 100 * (1 - exp(-raw / K)) ) // 饱和函数,K≈4.2
```

标定(单测锁定这些区间,K 取值令其成立):

| 情形 | raw | score 期望 |
|---|---|---|
| 1 个 mag-1 点 | 1.6 | ~32–34 |
| 1 个 mag-2 点 | 2.6 | ~46–48 |
| 1 个 mag-3 点 | 3.6 | ~57–59 |
| 3 个点 / 2 类 | ~7.2 | ~82 |
| 丰富的一天(raw≥12) | 12+ | ≥94 |

> 注:首点偏低是刻意的——留出成长空间,让「今天比昨天多记一点」有可见提升。UI 上配合鼓励语,
> 低分也不打击。空记录(0 点)= 0 分;但「今天很难,我撑过来了」应被分析器提炼为 ≥1 个
> mindset 点(mag≥1),所以只要认真记录就不会是 0。

**DailyLog.score**:把当天所有 entry 的 progressPoints 合并后,用同一公式整体计算
(而非各 entry 分数相加),这样多次记录同一天不会线性膨胀。

### 连续天数 streak(`core/streak.ts`)
- 「活跃日」= 该本地日期至少有 1 条 entry。
- `current`:从今天(若今天有记录)或昨天起,向前数连续活跃日;今天**未**记录不立即断,
  以「昨天」为锚继续计 current(给用户当天补记的机会)。
- `longest`:历史最长连续活跃日段。
- 全部基于 `core/date.ts` 的本地日期函数,不受时区/UTC 影响。

边界单测覆盖:空、单日、隔天断裂、今天未记但昨天记了、跨月。
