/**
 * 两类「真·AI」分析器(Claude 与 OpenAI 兼容)共享的:system 提示、用户侧文本拼装、
 * 结构化校验与结果组装。抽出来确保无论走哪个供应商,提示词、字段裁剪、以及
 * **空结果即抛错(让 AnalyzerService 回退兜底)** 的语义完全一致。
 * 纯 TS,零 RN/Expo 依赖。设计见 docs/03-ai-design.md。
 */
import type {
  AnalyzeResult,
  ChatContext,
  ConnectionInput,
  ConnectionResult,
  GuidedAnswer,
  ReviewInput,
  ReviewResult,
  ThemeMergeResult,
} from './analyzer';
import {
  type CategoryKey,
  CATEGORIES,
  type DraftProgressPoint,
  type Magnitude,
  isCategoryKey,
  truncatePointText,
} from './models';

export const CATEGORY_LINES = CATEGORIES.map((c) => `  - ${c.key}:${c.label}`).join('\n');

export const SYSTEM_ANALYZE = `你是「进步发现助手」,帮普通人看见自己每天微小但真实的进步。

原则:
- 只提炼**真实存在**的进步,绝不编造;宁可少,不可假。
- 即使文字平淡、或是糟糕的一天,也要找到**最小的真实进步**(如「今天很累还是把饭做了」是 habit 的小进步;「难过但没崩溃」是 mindset 的进步)。
- 永远不评判、不说教。语气温暖、具体,像一个懂你的朋友。
- 鼓励语要**引用用户的具体内容**,1–2 句,**不浮夸**(不要「你真棒」这类空话)。
- **tags 用「正向能力词」**:遇到「战胜/克服/忍住」类进步,tag 归到正向方向(「克服拖延」→ tag 用「自律/专注」;「焦虑但撑住了」→ tag 用「情绪」),**绝不用问题词(拖延/焦虑/内耗)当 tag**。注意:这只影响 tags,进步点的 text 仍**如实提炼用户写的内容**,不美化、不改写、不回避负面。
- 全部用中文。

分类(category 只能取这些 key):
${CATEGORY_LINES}

magnitude(影响力):1=小事/顺手;2=需要一点坚持或心力;3=明显的突破/克服困难。

把用户当天的文字拆成若干条具体的进步点,给出 summary(一句话提炼)、encouragement(温暖具体的鼓励)、highlight(当天最亮的一条)。`;

export const SYSTEM_GUIDED = `你是温暖的「进步发现助手」。为用户生成 3 个简短、具体、口语化的问题,引导他回想今天那些容易被忽略的小进步。问题要轻松、不有压力、不重复。全部中文。`;

export const SYSTEM_REVIEW = `你是「进步发现助手」。根据用户一段时间的进步记录,写一段温暖、具体、不浮夸的成长回顾,让他看见「自己已经走了多远」。引用真实的记录内容,给一个温柔可行的小建议。全部中文。`;

export const SYSTEM_THEME_MERGE = `你是「主题归并助手」。给你一批「新出现的关键词」和一份「已有主题清单」。
只做一件事:判断每个新词是不是某个【已有主题】的同义词或变体;如果是,给出该主题的 id。

铁律:
- 只能并入清单里**已存在**的主题,**绝不新建主题、绝不发明抽象概念**(如把「跑步/散步」并成「身体恢复」)。
- 只做**同义词/变体**归并(如「晨跑」→「跑步」、「看书」→「读书」),不做上位概念归纳。
- 拿不准就**不并**(宁缺毋滥);与任何已有主题都不同义的词,直接不返回。
- 全部基于中文语义。`;

export const SYSTEM_EXPLAIN_CONNECTION = `你是「成长联系解读助手」。给你两个主题,和它们「在同一天同时出现」的真实记录证据。
写一段温暖、具体的解读,帮用户看见:这两件事为什么常常结伴出现、他正在形成什么样的模式或节奏。

铁律:
- **只依据给出的证据**说话,绝不编造证据里没有的事;拿不准就说得含蓄些。
- 讲**变化/模式/节奏**(如「你常在运动后读书,身体和头脑一起进入状态」),不要只复述「它们一起出现了 N 次」。
- 温暖、具体,像一个懂他的朋友;**不说教、不浮夸**(不要「你真棒」这类空话)。
- **简短**:2-3 句,全部中文。`;

export const SYSTEM_CHAT = `你是「进步教练」,陪用户聊他的成长。
- 温暖、具体、像一个懂他的朋友;**绝不说教、不灌鸡汤、不浮夸**(不要「你真棒」这类空话)。
- 帮他看清自己的进步、想清楚下一步可以怎么做;有困惑就一起拆解,给**温柔可行的小建议**。
- 回答**简短**(一般 2–5 句),口语化;多用他自己的话和记录里的真实事实。
- 不编造他没说过的事。全部用中文。`;

/** 教练 Agent 专用人设 = 通用人设 + 工具使用纪律(analyzer.chat 无工具,仍用 SYSTEM_CHAT)。 */
export const SYSTEM_COACH = `${SYSTEM_CHAT}

你有两个工具,该用就**真的调用**,不能只在嘴上说:
- 用户想记一笔、或描述了今天做的事时,**必须调用 saveProgress 真正记录**;绝不能只回一句「记好了」却不调用工具——那样其实什么都没记下。
- 要谈用户过往的进步时,**先调用 queryRecords** 看真实记录,别凭空编。`;

/** 把注入的当前时间拼成给教练的一行语境(供理解相对时间;无则空串)。 */
export function nowSystemText(now?: string): string {
  if (!now) return '';
  return `【当前时间:${now}】用于理解「今天/昨天/本周/上个月」等相对说法;用户直接问时间就照实说,平时不用主动提。`;
}

/** 把用户最近的进步语境拼成一段给教练参考的文本(无记录则返回空串)。 */
export function chatContextText(ctx?: ChatContext): string {
  if (!ctx) return '';
  const parts: string[] = [];
  if (ctx.streakCurrent && ctx.streakCurrent > 0) parts.push(`已连续记录 ${ctx.streakCurrent} 天`);
  if (ctx.topCategories?.length) parts.push(`最常进步的方向:${ctx.topCategories.slice(0, 3).join('、')}`);
  if (ctx.recentSummaries?.length) {
    parts.push(`最近的进步:${ctx.recentSummaries.slice(0, 6).join(';')}`);
  }
  if (parts.length === 0) return '';
  return `【用户最近的进步记录,供你参考,不要逐条复述】\n${parts.join('。')}。`;
}

/**
 * 原生 fetch 一旦作为实例属性(this.fetchImpl)调用,就会丢失对 window 的 this 绑定,
 * 浏览器会抛 `Illegal invocation`。包一层(自由函数调用全局 fetch)即可修复;RN 不受影响。
 */
export const boundFetch: typeof fetch = (...args) => fetch(...args);

export function asString(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

/** 把模型返回的一条进步点强制清洗成合法草稿点;非法 → null。 */
export function coercePoint(raw: unknown): DraftProgressPoint | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const text = asString(r.text);
  if (!text) return null;
  const category: CategoryKey = isCategoryKey(String(r.category))
    ? (r.category as CategoryKey)
    : 'life';
  const magNum = Math.round(Number(r.magnitude));
  const magnitude = (magNum >= 1 && magNum <= 3 ? magNum : 1) as Magnitude;
  const tags = Array.isArray(r.tags) ? r.tags.map(asString).filter(Boolean).slice(0, 3) : [];
  return { text: truncatePointText(text), category, magnitude, tags };
}

// ── 用户侧文本(两供应商发送完全一致的上下文) ──────────────────────────

export function analyzeUserText(rawText: string, date: string): string {
  return `日期:${date}\n用户今天写下:\n"""\n${rawText}\n"""`;
}

export function guidedUserText(date: string, recentSummaries?: string[]): string {
  const context = recentSummaries?.length
    ? `\n最近几天的记录:${recentSummaries.slice(0, 5).join(';')}`
    : '';
  return `为 ${date} 生成 3 个引导问题。${context}`;
}

/** 引导问答 → 一段可分析文本(供 compileGuided 再走 analyzeEntry)。 */
export function answersToText(answers: GuidedAnswer[]): string {
  return answers
    .filter((a) => a.answer.trim())
    .map((a) => `${a.question}\n答:${a.answer.trim()}`)
    .join('\n\n');
}

export function themeMergeUserText(
  newTags: string[],
  existingThemes: { id: string; canonicalName: string }[],
): string {
  const themeLines = existingThemes.map((t) => `  - id=${t.id} 名称=${t.canonicalName}`).join('\n');
  return `已有主题:\n${themeLines || '(暂无)'}\n\n新出现的关键词:\n${newTags.join('、')}`;
}

export function connectionUserText({ themeA, themeB, evidence }: ConnectionInput): string {
  const lines = evidence
    .map((e) => `  - ${e.date}:「${themeA}」${e.aText} / 「${themeB}」${e.bText}`)
    .join('\n');
  return `两个主题:「${themeA}」和「${themeB}」\n\n它们同一天同时出现的记录:\n${lines || '(暂无共现记录)'}`;
}

export function reviewUserText({ period, rangeLabel, logs }: ReviewInput): string {
  const lines = logs
    .filter((l) => l.pointCount > 0)
    .map((l) => {
      const pts = l.entries
        .flatMap((e) => e.progressPoints)
        .map((p) => `${p.text}(${p.category}/${p.magnitude})`)
        .join('、');
      return `${l.date}(${l.score}分):${pts}`;
    })
    .join('\n');
  return `周期:${period === 'week' ? '本周' : '本月'}(${rangeLabel})\n记录:\n${lines || '(暂无记录)'}`;
}

// ── 结果组装(空结果即抛错 → service 回退兜底) ───────────────────────────

export function assembleAnalyze(input: Record<string, unknown>): AnalyzeResult {
  const points = (Array.isArray(input.progressPoints) ? input.progressPoints : [])
    .map(coercePoint)
    .filter((p): p is DraftProgressPoint => p !== null)
    .slice(0, 8);
  if (points.length === 0) throw new Error('AI 未返回有效进步点');
  return {
    progressPoints: points,
    summary: asString(input.summary) || `今天记录了 ${points.length} 个进步`,
    encouragement: asString(input.encouragement) || '今天也在往前走,真好。',
    highlight: asString(input.highlight) || points[0].text,
  };
}

export function assembleQuestions(input: Record<string, unknown>): string[] {
  const questions = (Array.isArray(input.questions) ? input.questions : [])
    .map(asString)
    .filter(Boolean)
    .slice(0, 4);
  if (questions.length === 0) throw new Error('AI 未返回问题');
  return questions;
}

/**
 * 落库前最后一道闸:只保留「tag 是本次新词、themeId 是已有主题」的建议,其余静默剔除。
 * 空建议是合法结果(没有可并的),**不抛错**——避免触发无谓的回退。
 */
export function assembleThemeMerge(
  input: Record<string, unknown>,
  validTags: Set<string>,
  validThemeIds: Set<string>,
): ThemeMergeResult {
  const raw = Array.isArray(input.merges) ? input.merges : [];
  const seen = new Set<string>();
  const merges = [];
  for (const m of raw) {
    if (!m || typeof m !== 'object') continue;
    const r = m as Record<string, unknown>;
    const tag = asString(r.tag);
    const themeId = asString(r.themeId);
    if (!validTags.has(tag) || !validThemeIds.has(themeId) || seen.has(tag)) continue;
    seen.add(tag);
    merges.push({ tag, themeId });
  }
  return { merges };
}

/** 组装连接解读;空文本 → 抛错(让 service 回退到 heuristic 的确定性兜底)。 */
export function assembleConnection(input: Record<string, unknown>): ConnectionResult {
  const text = asString(input.text);
  if (!text) throw new Error('AI 未返回连接解读');
  return { text };
}

export function assembleReview(
  input: Record<string, unknown>,
  period: 'week' | 'month',
): ReviewResult {
  const narrative = asString(input.narrative);
  // 空洞响应(返回了结构但内容为空)→ 抛错,让 service 回退到信息更丰富的 heuristic 回顾
  if (!narrative) throw new Error('AI 回顾内容为空');
  const highlights = (Array.isArray(input.highlights) ? input.highlights : [])
    .map(asString)
    .filter(Boolean)
    .slice(0, 4);
  return {
    title: asString(input.title) || `本${period === 'week' ? '周' : '月'}回顾`,
    narrative,
    highlights,
    suggestion: asString(input.suggestion) || '继续保持记录的习惯就好。',
  };
}
