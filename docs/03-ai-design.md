# 03 · AI 设计

> 实体类型见 [02-data-model.md](./02-data-model.md)。本文件定义 `core/analyzer.ts` 接口
> 与三种实现。**核心原则:接口化 + 离线兜底——没有 API key 也能完整使用,有 key 则增强。**
> 供应商可在「我的」里切换:Claude / DeepSeek / 自定义(任意 OpenAI 兼容)。

## 总纲:AI 与代码的分工线(本项目宪法)

一切 AI 相关设计,先落到这条线上:

> **AI 判断「语义与意义」(想一次、随即落库固定);代码守「结构与记账」(确定性、持续重算)。**

- **AI 擅长、就交给它**:听懂人话(提炼进步点、分类、归主题、正向改写)、说人话
  (鼓励、连接解读、对话)。这些是**理解与叙事**。
- **代码擅长、绝不交给 AI**:计分、主题统计、共现建图、连续天数——这些是**可数的事实
  与稳定的结构**。让 AI 来数只会幻觉、漂移、且费 token。

**为什么这样分**:成长 Wiki 唯一值钱的是**可信**。全代码 → 冷数字、没洞察;全 AI →
编造你的成长、会飘、不可信。正解是**代码搭骨架、AI 注入意义**。

**落地推论**(每个 AI 能力都按此归位):

| 环节 | AI 做(语义/意义 · 一次性 · 落库) | 代码做(结构/统计 · 确定性 · 持续) |
|---|---|---|
| 提炼 | rawText → 进步点 + 正向 tag | 算分(`scoring.ts`) |
| 归主题 | 判断归哪个已有主题 / 新建并命名 / 正向改写(拖延→自律) | 决定落进 `aliases`,`syncThemes` 全量重算统计 |
| 主题链接 | 解读「为什么结伴、在形成什么模式」、筛出有意义的连接 | 数共现、建图(`graph.ts`)、`edgeKey` 稳定 |

**关键手法——AI 的决定必须「落库固定」**:AI 一旦决定「拖延→自律」,就写进
`theme.aliases`(单一事实源);之后确定性层照旧滚动,同一输入不再抖。这样**既让 AI 决定,
又不破坏**[主题模型铁律](./02-data-model.md)(稳定 ID、统计不漂移)。

## 接口

```ts
interface ProgressAnalyzer {
  readonly kind: 'claude' | 'deepseek' | 'custom' | 'heuristic';

  // 把一段自由文字 → 结构化进步分析
  analyzeEntry(input: AnalyzeInput): Promise<AnalyzeResult>;

  // 生成「引导式提问」的几个问题(每天 30 秒那条流程)
  generateGuidedQuestions(ctx: GuidedContext): Promise<string[]>;

  // 把引导问答 → 一段可分析文本(再走 analyzeEntry),或直接产出分析
  compileGuided(qa: { question: string; answer: string }[]): Promise<AnalyzeResult>;

  // 周/月成长回顾
  generateReview(input: ReviewInput): Promise<ReviewResult>;

  // 多轮对话(「进步教练」),返回下一句回复
  chat(input: ChatInput): Promise<string>;

  // 主题层:把没进同义词表的新词保守地并入已有主题(仅同义/变体,不新建/不抽象)
  refineThemes(input: ThemeMergeInput): Promise<ThemeMergeResult>;

  // 连接解读:解释两主题为什么常一起出现、在形成什么模式(基于真实共现证据)
  explainConnection(input: ConnectionInput): Promise<ConnectionResult>;
}

type ConnectionEvidence = { date: string; aText: string; bText: string }; // 某天两主题各记了什么
type ConnectionInput = { themeA: string; themeB: string; evidence: ConnectionEvidence[] };
type ConnectionResult = { text: string }; // 2-3 句温暖、基于证据的解读

type ChatMessage = { role: 'user' | 'assistant'; content: string };
type ChatContext = { streakCurrent?: number; recentSummaries?: string[]; topCategories?: string[] };
type ChatInput = { messages: ChatMessage[]; context?: ChatContext };

type AnalyzeInput = { rawText: string; date: string };
type AnalyzeResult = {
  progressPoints: Omit<ProgressPoint, 'id'>[]; // id 由 core 赋
  summary: string;
  encouragement: string;
  highlight?: string;
};
type ReviewInput = { period: 'week' | 'month'; rangeLabel: string; logs: DailyLog[] };
type ReviewResult = { title: string; narrative: string; highlights: string[]; suggestion: string };
```

`analyzeEntry` 不返回 `score`——分数由 `core/scoring.ts` 对返回的 points 确定性计算,保证
两种实现一致、可解释。

## 实现一:HeuristicAnalyzer(离线兜底,纯 TS)

无 key 时使用,保证 App 完整可用且有正反馈。

- **切分**:按 `。!?;\n!?;` 切句,再按 `,、，` 适度细分,过滤过短/无意义片段。
- **分类**:`category = matchByKeywords(clause)`。每个 Category 有关键词字典(如 health:
  跑步/健身/早睡/喝水/运动…;learning: 读/学/看完/弄懂/课…),命中得分最高者;都不中 → `life`。
- **magnitude**:基于信号词与长度——含「完成/坚持/第一次/终于/突破」+1;长句 +1;封顶 3,保底 1。
- **summary**:最高 magnitude 的点,或「今天记录了 N 个进步」。
- **highlight**:magnitude 最高的点文本。
- **encouragement**:按 score 区间 + 主类别,从**精选中文鼓励语库**里挑一条;用 `date` 做
  确定性选择(同一天稳定、跨天变化),避免每次刷新都变。语气温暖、具体、不浮夸。
- **引导问题**:从精选问题库按日期轮换取 3–4 条。
- **compileGuided**:把问答拼成文本走 analyzeEntry。
- **generateReview**:统计式报告——天数、进步点数、各类别分布、最长连续、挑 magnitude 最高的
  几条作为高光、根据薄弱类别给一句温和建议(模板)。

> 兜底实现必须是**确定性**的(给定输入与 date,输出稳定),便于单测与可预期体验。

## 实现二:ClaudeAnalyzer(用 key 时增强)

用全局 `fetch` 直连 Anthropic Messages API(不引 SDK,RN/web 都稳)。

- **Endpoint**:`POST https://api.anthropic.com/v1/messages`
- **Headers**:
  - `x-api-key: <用户的 key>`
  - `anthropic-version: 2023-06-01`
  - `content-type: application/json`
  - `anthropic-dangerous-direct-browser-access: true` ← 让 web 目标也能直连(BYOK 本地优先,
    可接受;公开分发另见安全说明)
- **Model**:默认 `claude-haiku-4-5-20251001`(每日短任务,快且省、质量足够);可在设置切换到
  `claude-sonnet-4-6` 求更细腻的鼓励/回顾。
- **结构化输出**:用 **tool use**——定义工具 `record_analysis`,`input_schema` 对应
  `AnalyzeResult`,`tool_choice: {type:'tool', name:'record_analysis'}` 强制结构化,免解析易错。
- **Prompt 缓存**:把**静态 system 段**(角色设定 + 8 类 taxonomy + magnitude 量纲 + 语气规范 +
  少量 few-shot)放进单独的 `system` block 并加 `cache_control: {type:'ephemeral'}`,每日多次调用
  命中缓存、省 token。动态部分(用户当天文字)放 user message。

### System Prompt 要点(写进 `claude-analyzer.ts` 常量,可缓存)
- 你是「进步发现助手」:帮**普通人看见自己每天微小但真实的进步**。
- **只提炼真实存在的进步,绝不编造**;宁可少、不可假。
- 即使文字平淡或是糟糕的一天,也要找到**最小的真实进步**(如「今天很累但还是把饭做了」=
  habit/health 的 mag-1;「难过但没有崩溃」= mindset)。永远不评判、不说教。
- 语气:温暖、具体、像懂你的朋友;**不浮夸、不空洞鼓励**(不要「你真棒」这种)。
- 输出中文。`encouragement` 要引用用户的具体内容,1–2 句。
- 按 [02-data-model.md](./02-data-model.md) 的 Category/magnitude 规范打标。
- **正向 tag(呼应总纲)**:「战胜/克服/忍住」类进步,tag 用正向能力词(克服拖延→自律/专注、
  焦虑但撑住→情绪),**绝不用问题词当 tag**;但进步点 `text` 如实保留用户原话,不美化。离线
  兜底靠 `core/positive-reframe.ts` 的小映射(问题词→正向能力),保证无 key 时也不产负面主题节点。

### 失败与回退
- 网络/鉴权/超时/解析失败 → **自动回退 HeuristicAnalyzer**,并在结果上标记 `analyzedBy:'heuristic'`,
  UI 轻提示「AI 暂不可用,已用本地分析」。绝不因 AI 失败而阻断记录。
- 超时上限(如 20s);请求可取消(AbortController)。

## 实现三:OpenAICompatibleAnalyzer(DeepSeek / 自定义)

覆盖 **DeepSeek 及任意 OpenAI 兼容服务**(OpenAI / Kimi / 通义 / 硅基流动 / 本地 Ollama 等)。
与 Claude 路径**共享同一套提示词 / 校验 / 组装**(`core/analyzer-shared.ts`),只是传输层不同。

- **Endpoint**:`POST <baseUrl>/chat/completions`(`chatCompletionsEndpoint()` 容忍尾斜杠与已带路径)。
  - DeepSeek:`baseUrl = https://api.deepseek.com`,模型 **`deepseek-v4-flash`(快/省)/ `deepseek-v4-pro`(强)**
    (V4,2026)。旧名 `deepseek-chat`/`deepseek-reasoner` 于 **2026/07/24 下线**,`resolveDeepseekModel()`
    会把空值/旧名自动迁移到 V4 Flash。
  - 自定义:用户在设置里填 Base URL + 模型名。
- **Headers**:`authorization: Bearer <用户的 key>`、`content-type: application/json`。
- **结构化输出**:无 Anthropic 那种 tool use,改用 **JSON 模式**——`response_format: {type:'json_object'}`
  + 在提示词里明确要求「只输出 JSON 对象」。`extractJsonObject()` 稳健解析(容忍 ```json 围栏与前后多余文字)。
- **回退语义同上**:非 2xx / 空响应 / 非法 JSON / 空进步点 → 抛错 → 回退 Heuristic。
- **fetch 绑定(踩过的坑)**:原生 `fetch` 作为实例属性(`this.fetchImpl`)调用会丢失 window 绑定,
  浏览器抛 `Illegal invocation`(请求根本没发出),导致 web 上 AI 永远静默退回本地。统一用
  `boundFetch`(`analyzer-shared.ts`)包一层修复。DeepSeek 实测可从浏览器直连,web/native 均可用。

## 进步教练(对话)

除了「写一句 → 提炼进步」,还有一个**对话页**(`src/app/chat.tsx`,入口在「今天」页)。它复用当前选定的
供应商与 key,是另一种 AI 入口而非另开聊天产品。

- **人设**:`SYSTEM_CHAT`(`analyzer-shared.ts`)——温暖、简短、不说教、不灌鸡汤的「进步教练」。
- **个人语境**:`store/app-context.tsx` 的 `chat()` 自动注入 `ChatContext`(连续天数 + 最常进步方向 +
  最近几条小结),由 `chatContextText()` 拼成一段给模型参考,所以教练基于**真实记录**聊,而非泛泛而谈。
- **传输**:Claude 走 messages 多轮(静态人设加缓存、语境作第二个 system block,**不强制 tool**,取纯文本);
  OpenAI 兼容走 `/chat/completions` 纯文本(**不加 `response_format`**)。只带最近 12 轮控制 token。
- **回退(与提炼不同)**:聊天是交互式的,**配了 AI 时调用失败不静默退回本地**,而是把真实错误冒泡,
  对话页显示原因(401=key 无效/无额度、404=模型名错、网络),提示去「我的」检查 key。
  只有**没配 AI**(无 primary)才用 `HeuristicAnalyzer.chat` 给一句诚实温暖的话、指路去设置启用。

### 教练 Agent(能记录 / 查询 · 工具循环)

教练从「只会聊」升级成**能干活的 agent**:模型自主决定何时**帮你记一笔 / 查你的进步**。设计标定见
`docs/coach-agent-b1-spec.md`。分层如下(纯 core 引擎 + 注入的执行/模型):

- **引擎** `core/coach-agent.ts`(纯 TS、零 RN/Expo):跑「工具调用循环」——`caller.next()` 返回终答则收尾,
  返回 `tool_calls` 则逐个 `executor.execute()`、把结果回喂,直到终答或 `maxSteps`(默认 5,到顶温柔收尾)。
  引擎**不碰存储/网络/时钟**,只走注入的 `ToolExecutor` / `ToolModelCaller`。
- **工具**(`core/coach-tools.ts`):`saveProgress`(write,走 analyze→scoring→落库真管线)、
  `queryRecords`(read,走 `core/coach-query.ts` 的**确定性结构化查询**——查询=事实=代码管,不走 RAG)、
  **整理类(C)**:`renameTheme`/`mergeThemes`(write,走 `core/theme-organize.ts`)。
- **模型适配**:`ClaudeToolCaller`(Anthropic tool use,`tool_choice:auto`,`tool_use`/`tool_result` 块映射)、
  `OpenAICompatibleToolCaller`(DeepSeek/自定义,function calling)。供应商中立的 `CoachTurn` 由 caller 各自映射。
- **写操作 = AI 决定即执行 + 事后撤销**(不弹确认):乐观执行比每句确认顺滑。`tool_result` 事件带 `write` 标记 +
  `data`;`chat.tsx` 按 `data` 形状给撤销:`entryId`→删记录(saveProgress)、`themesBefore` 快照→还原主题(整理类)。
- **整理只重排派生主题、不动记录(entries)**:`renameTheme`(改名,撞名则拒绝、引导合并)、`mergeThemes`(折别名、丢 from、`syncThemes` 重算);
  按**可读名字**指认(`findThemeByName`,不暴露 `t_` id);合并不可逆 → 撤销用**操作前主题快照**还原(`restoreThemes`)。
- **接线**(`store/app-context.tsx` `coach()`):按当前供应商造 caller(`services/coach.ts` `createCoachCaller`);
  执行器在 app 侧实现(`saveProgress`→`saveAnalyzedEntry`、`queryRecords`→`queryProgressSummary(读最新库)`)。
  **无 key → 内部退回 `HeuristicAnalyzer.chat`** 的诚实一句话并包成 `CoachRunOutput`,UI 单一路径无需分支。
- **CLI 自测**:`npm run cli -- coach "帮我记一笔:…"`(有 key 真调,无 key 走脚本 caller 演示循环)。

## 连接解读(星图的「边」的意义)

星图的边本是「共现次数」的冷数字。`explainConnection` 把它升级成一段解读:**为什么两个主题常一起
出现、你在形成什么模式**。这是主题层里 **AI 叙事的落点**(主题详情页展开某条联系时触发)。

- **人设**:`SYSTEM_EXPLAIN_CONNECTION`(`analyzer-shared.ts`)——只依据给的证据说话、讲变化/模式、
  2-3 句、温暖不浮夸、不编造。
- **有据可依**:`app-context.explainConnection(aId,bId)` 先用 `coOccurrencesOf`(`core/insights.ts`)取
  两主题**同条记录内共现**的真实证据(哪天、各记了什么,裁最近 ~8 条),再拼进用户侧文本喂模型。
- **按需 + 落库缓存**:点开某条联系才生成一次,结果落库 `dp:edge_insights`,之后读缓存不重算
  (对齐主题模型铁律)。共现明显增长(≥3)时提示可「重新解读」。
- **无 key 也有话说**:与 `refineThemes`(离线返回空)不同——`HeuristicAnalyzer.explainConnection` 用
  `describeConnection` 基于真实证据拼一段**确定性**文字,保证离线不留白;AI 失败也回退到它。
- **传输**:Claude 走 `record_connection` tool use;OpenAI 兼容走 JSON 模式取 `{text}`;空文本即抛错触发回退。

## CLI 调试

`npm run cli -- analyze "<文字>"`:有 `DEEPSEEK_API_KEY` 走 DeepSeek;否则有 `ANTHROPIC_API_KEY`
走 Claude;都没有走 heuristic。可用 `DEEPSEEK_MODEL` / `DEEPSEEK_BASE_URL` / `ANTHROPIC_MODEL` 覆盖。
`npm run cli -- guided` 打印引导问题;`npm run cli -- review week` 测回顾。
让 AI 行为可在终端独立验证(见 [01-architecture.md](./01-architecture.md#可-cli-化与可测试))。

## 安全说明(发布相关)
BYOK + 本地存 key(SecureStore,每个供应商各一槽)对**个人使用**没问题。若日后公开分发并想内置
共享 key,**绝不能**把密钥打进客户端——需经自建轻代理。详见 [04-roadmap.md](./04-roadmap.md) 发布部分。
