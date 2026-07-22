/**
 * 核心层 / AI 命令行工具,便于脱离模拟器调试。
 *   npm run cli -- analyze "今天读完一章书,还去跑了步"
 *   npm run cli -- wiki "今天很焦虑但把方案写完了"   # 看一句话如何编进成长 Wiki
 *   npm run cli -- coach "帮我记一笔:今天跑步5公里"  # 教练 Agent 单发(有 key 真调 Claude,否则离线演示)
 *   npm run cli -- coach                             # 完整智能体:多轮对话(需真 key,记忆累积)
 *   npm run cli -- guided
 *   npm run cli -- review week
 *   npm run cli -- demo
 * 选择 AI:有 DEEPSEEK_API_KEY 走 DeepSeek;否则有 ANTHROPIC_API_KEY 走 Claude;都没有走本地兜底。
 */
import { createInterface } from 'node:readline';
import { buildDailyLogs } from '../src/core/aggregate';
import type { ChatMessage } from '../src/core/analyzer';
import { AnalyzerService, buildEntry } from '../src/core/analyzer-service';
import { ClaudeAnalyzer } from '../src/core/claude-analyzer';
import { ClaudeToolCaller } from '../src/core/claude-tool-caller';
import {
  CoachAgent,
  type CoachEvent,
  type ModelStep,
  type ToolCall,
  type ToolExecutor,
  type ToolModelCaller,
  type ToolResult,
} from '../src/core/coach-agent';
import { type QueryPeriod, queryProgressSummary } from '../src/core/coach-query';
import { COACH_TOOLS } from '../src/core/coach-tools';
import { addDays, dateKey, describeNow } from '../src/core/date';
import {
  canUse,
  describeEntitlement,
  type Feature,
  grantPro,
  isPro,
  type PlanId,
  toFree,
} from '../src/core/entitlement';
import { HeuristicAnalyzer } from '../src/core/heuristic-analyzer';
import { createInMemoryRepository } from '../src/core/repository';
import { categoryOf, type Entry, type Theme } from '../src/core/models';
import { findThemeByName, mergeThemes, renameTheme } from '../src/core/theme-organize';
import {
  DEEPSEEK_BASE_URL,
  DEFAULT_DEEPSEEK_MODEL,
  OpenAICompatibleAnalyzer,
  resolveDeepseekModel,
} from '../src/core/openai-compatible-analyzer';
import { OpenAICompatibleToolCaller } from '../src/core/openai-compatible-tool-caller';
import { streakFromEntries } from '../src/core/streak';
import { makeEntry } from '../src/core/testkit';
import { findUnthemedTags, syncThemes } from '../src/core/themes';

function makeService(): AnalyzerService {
  const heuristic = new HeuristicAnalyzer();
  const ds = process.env.DEEPSEEK_API_KEY;
  if (ds) {
    return new AnalyzerService(
      new OpenAICompatibleAnalyzer({
        kind: 'deepseek',
        apiKey: ds,
        baseUrl: process.env.DEEPSEEK_BASE_URL || DEEPSEEK_BASE_URL,
        model: process.env.DEEPSEEK_MODEL || DEFAULT_DEEPSEEK_MODEL,
      }),
      heuristic,
    );
  }
  const key = process.env.ANTHROPIC_API_KEY;
  const primary = key
    ? new ClaudeAnalyzer({ apiKey: key, model: process.env.ANTHROPIC_MODEL })
    : null;
  return new AnalyzerService(primary, heuristic);
}

function hr() {
  console.log('─'.repeat(48));
}

async function cmdAnalyze(text: string) {
  if (!text) return console.log('用法: npm run cli -- analyze "今天做了什么"');
  const svc = makeService();
  const today = dateKey();
  const { result, analyzedBy } = await svc.analyze({ rawText: text, date: today });
  const entry = buildEntry({ rawText: text, result, analyzedBy, date: today });
  hr();
  console.log(`📝 输入:${text}`);
  console.log(`🔎 分析器:${analyzedBy}${svc.usingAI ? '' : '(无 API key,本地兜底)'}`);
  console.log(`⭐ 进步分:${entry.analysis.score}/100`);
  console.log(`💬 ${entry.analysis.encouragement}`);
  console.log(`📌 小结:${entry.analysis.summary}`);
  console.log('进步点:');
  for (const p of entry.progressPoints) {
    const c = categoryOf(p.category);
    const tags = p.tags.length ? '  #' + p.tags.join(' #') : '';
    console.log(`   ${c.emoji} [${c.label}] ${p.text}  (强度${p.magnitude})${tags}`);
  }
  hr();
}

/**
 * 「一句话 → 编进成长 Wiki」的完整链路,终端可见:
 *   进步点/tag(阶段一正向归 tag)→ 确定性建主题 → 有 key 时 AI 保守归并新词 → Wiki 快照。
 * 只读演示(用一次性 in-memory,不落库),便于脱离 App 验证 AI 管理这条路。
 */
async function cmdWiki(text: string) {
  if (!text) return console.log('用法: npm run cli -- wiki "今天做了什么"');
  const svc = makeService();
  const today = dateKey();
  const now = new Date().toISOString();

  const { result, analyzedBy } = await svc.analyze({ rawText: text, date: today });
  const entry = buildEntry({ rawText: text, result, analyzedBy, date: today });

  // 确定性建 Wiki(离线也可,与 app-context.saveAnalyzedEntry 同一函数)
  let themes = syncThemes([entry], [], now);

  hr();
  console.log(`📝 输入:${text}`);
  console.log(`🔎 分析器:${analyzedBy}${svc.usingAI ? '' : '(无 key,离线兜底)'}`);
  console.log('进步点 → tag:');
  for (const p of entry.progressPoints) {
    const c = categoryOf(p.category);
    const tags = p.tags.length ? '  #' + p.tags.join(' #') : '  (无 tag)';
    console.log(`   ${c.emoji} ${p.text}${tags}`);
  }

  // AI 管理的一步:把没进离线同义词表的新词,保守并入已有主题(有 key 才跑)
  const newTags = findUnthemedTags([entry], themes);
  if (svc.usingAI && newTags.length) {
    const { merges } = await svc.refineThemes({
      newTags,
      existingThemes: themes.map((t) => ({ id: t.id, canonicalName: t.canonicalName })),
    });
    if (merges.length) {
      console.log('🤖 AI 归并:');
      const byId = new Map(themes.map((t) => [t.id, t]));
      for (const m of merges) {
        const t = byId.get(m.themeId);
        if (t && !t.aliases.includes(m.tag)) {
          t.aliases.push(m.tag);
          console.log(`   「${m.tag}」→ 并入「${t.canonicalName}」`);
        }
      }
      themes = syncThemes([entry], [...byId.values()], now); // 决定落进 aliases 后确定性重算
    } else {
      console.log('🤖 AI 归并:无(新词各自成主题)');
    }
  } else if (newTags.length) {
    console.log(`🌱 新词(暂各自成主题;有 key 时 AI 可保守归并):${newTags.join('、')}`);
  }

  console.log('📚 Wiki 主题:');
  for (const t of themes) {
    const c = categoryOf(t.category);
    console.log(`   ${c.emoji} ${t.canonicalName}  ×${t.count} / ${t.days}天  别名[${t.aliases.join(',')}]`);
  }
  hr();
}

/**
 * 教练 Agent 的内存执行器:saveProgress 走真管线(analyze→buildEntry→存内存),
 * queryRecords 从内存过滤。返回 summary 会短——回喂模型、省 token。
 */
function makeCoachExecutor(svc: AnalyzerService): { executor: ToolExecutor; entries: Entry[] } {
  const entries: Entry[] = [];
  let themes: Theme[] = []; // 沙盒里维护主题,支持整理工具(改名/合并)在 REPL 里跨轮持续
  const executor: ToolExecutor = {
    async execute(c: ToolCall): Promise<ToolResult> {
      const now = new Date().toISOString();
      if (c.name === 'saveProgress') {
        const text = String((c.args as { text?: string }).text ?? '').trim();
        if (!text) return { ok: false, summary: '没有可记录的内容' };
        const date = dateKey(); // 日期由系统定,一律记今天(模型不再自己填,防瞎编)
        const { result, analyzedBy } = await svc.analyze({ rawText: text, date });
        const entry = buildEntry({ rawText: text, result, analyzedBy, date });
        entries.push(entry);
        themes = syncThemes(entries, themes, now); // 同步主题(供后续整理)
        const pts = entry.progressPoints.map((p) => p.text).join('、');
        return { ok: true, summary: `已记录:${pts}(+${entry.analysis.score}分)` };
      }
      if (c.name === 'renameTheme') {
        const { from, to } = c.args as { from?: string; to?: string };
        const target = findThemeByName(themes, String(from ?? ''));
        if (!target) return { ok: false, summary: `没找到「${from ?? ''}」这个主题` };
        const res = renameTheme(entries, themes, target.id, String(to ?? ''), now);
        if (res.ok) themes = res.themes;
        return { ok: res.ok, summary: res.message };
      }
      if (c.name === 'mergeThemes') {
        const { from, into } = c.args as { from?: string; into?: string };
        const a = findThemeByName(themes, String(from ?? ''));
        const b = findThemeByName(themes, String(into ?? ''));
        if (!a) return { ok: false, summary: `没找到「${from ?? ''}」这个主题` };
        if (!b) return { ok: false, summary: `没找到「${into ?? ''}」这个主题` };
        const res = mergeThemes(entries, themes, a.id, b.id, now);
        if (res.ok) themes = res.themes;
        return { ok: res.ok, summary: res.message };
      }
      // queryRecords(读):走 core 的结构化查询(按 period 真正切时间范围 + theme 归一匹配)
      const { period, theme } = c.args as { period?: QueryPeriod; theme?: string };
      return { ok: true, summary: queryProgressSummary(entries, { period, theme }, dateKey()) };
    },
  };
  return { executor, entries };
}

/** 无 key 时的离线脚本模型:演示「记一笔 → 收尾」循环,便于终端自测(真跑需 ANTHROPIC_API_KEY)。 */
class ScriptedCaller implements ToolModelCaller {
  private step = 0;
  constructor(private readonly userText: string) {}
  async next(): Promise<ModelStep> {
    this.step++;
    if (this.step === 1) {
      return {
        kind: 'tool_calls',
        text: '我先帮你记一下。',
        calls: [{ id: 'demo_1', name: 'saveProgress', args: { text: this.userText } }],
      };
    }
    return { kind: 'final', text: '记好啦,这一步也算今天的一个小进步。想再聊聊吗?' };
  }
}

/** 选 Agent 的模型 caller:优先 DeepSeek(与 makeService 一致),其次 Claude;都没有返回 null。 */
function makeCoachCaller(): ToolModelCaller | null {
  const ds = process.env.DEEPSEEK_API_KEY;
  if (ds) {
    return new OpenAICompatibleToolCaller({
      apiKey: ds,
      baseUrl: process.env.DEEPSEEK_BASE_URL || DEEPSEEK_BASE_URL,
      model: resolveDeepseekModel(process.env.DEEPSEEK_MODEL || ''),
    });
  }
  const key = process.env.ANTHROPIC_API_KEY;
  if (key) return new ClaudeToolCaller({ apiKey: key, model: process.env.ANTHROPIC_MODEL });
  return null;
}

/** caller 的展示标签(给终端提示)。 */
function coachModelLabel(): string {
  if (process.env.DEEPSEEK_API_KEY)
    return `DeepSeek ${resolveDeepseekModel(process.env.DEEPSEEK_MODEL || '')}`;
  if (process.env.ANTHROPIC_API_KEY)
    return `Claude ${process.env.ANTHROPIC_MODEL || 'claude-haiku-4-5(默认)'}`;
  return '离线脚本演示';
}

async function cmdCoach(text: string) {
  if (!text) return console.log('用法: npm run cli -- coach "帮我记一笔:今天跑步5公里"');
  const svc = makeService();
  const { executor } = makeCoachExecutor(svc);
  const realCaller = makeCoachCaller();
  const caller = realCaller ?? new ScriptedCaller(text);

  hr();
  console.log(`🗣️  你:${text}`);
  console.log(
    `🔌 模型:${realCaller ? `${coachModelLabel()}(真调用)` : '离线脚本演示(无 key;设 DEEPSEEK_API_KEY 或 ANTHROPIC_API_KEY 走真模型)'}`,
  );
  console.log('');

  const agent = new CoachAgent({ caller, executor, tools: COACH_TOOLS });
  await agent.run({ messages: [{ role: 'user', content: text }], context: { now: describeNow() } }, (e: CoachEvent) => {
    if (e.type === 'assistant') console.log(`🤖 ${e.text}`);
    else if (e.type === 'tool_call') console.log(`   ⚙️  调用 ${e.call.name}(${JSON.stringify(e.call.args)})`);
    else if (e.type === 'tool_result')
      console.log(`   ${e.result.ok ? '✅' : '⚠️'} ${e.result.summary}${e.write ? '  [写·可撤销]' : ''}`);
  });
  hr();
}

/**
 * 完整智能体:多轮交互式教练(真 Claude)。同一进程内 entries 累积,
 * 所以能「先记几笔 → 再问这个月进步」。需 ANTHROPIC_API_KEY。输入 exit 退出。
 */
async function cmdCoachRepl() {
  const caller = makeCoachCaller();
  if (!caller) {
    console.log('完整智能体需真 key(DeepSeek 或 Claude)。先设置,再运行 `npm run cli -- coach`:');
    console.log('  DeepSeek · PowerShell: $env:DEEPSEEK_API_KEY="sk-..."');
    console.log('  DeepSeek · Git Bash:   export DEEPSEEK_API_KEY="sk-..."');
    console.log('  (或设 ANTHROPIC_API_KEY 走 Claude)');
    return;
  }
  const svc = makeService();
  const { executor, entries } = makeCoachExecutor(svc);
  const agent = new CoachAgent({ caller, executor, tools: COACH_TOOLS });
  const messages: ChatMessage[] = [];

  hr();
  console.log('🧑‍🏫 进步教练。随便聊、让我记一笔、或问问你的进步。输入 exit 退出。');
  console.log(`   模型:${coachModelLabel()}`);
  hr();

  const rl = createInterface({ input: process.stdin, output: process.stdout, prompt: '\n你 > ' });
  let closed = false;
  rl.on('close', () => {
    closed = true;
  });
  const prompt = () => {
    if (!closed) rl.prompt();
  };

  prompt();
  for await (const raw of rl) {
    const line = raw.trim();
    if (line === 'exit' || line === 'quit') break;
    if (!line) {
      prompt();
      continue;
    }
    messages.push({ role: 'user', content: line });
    try {
      const out = await agent.run(
        { messages: messages.slice(-24), context: { now: describeNow() } },
        (e: CoachEvent) => {
        if (e.type === 'assistant') console.log(`🤖 ${e.text}`);
        else if (e.type === 'tool_call')
          console.log(`   ⚙️  ${e.call.name}(${JSON.stringify(e.call.args)})`);
        else if (e.type === 'tool_result')
          console.log(`   ${e.result.ok ? '✅' : '⚠️'} ${e.result.summary}${e.write ? '  [写·可撤销]' : ''}`);
      });
      messages.push({ role: 'assistant', content: out.finalText });
    } catch (err) {
      console.log(`⚠️  出错:${(err as Error).message}`);
      messages.pop(); // 回滚本次用户输入,别污染后续历史
    }
    prompt();
  }
  rl.close();
  const rounds = messages.filter((m) => m.role === 'user').length;
  console.log(`\n👋 本次聊了 ${rounds} 轮,记了 ${entries.length} 条。回见。`);
}

async function cmdGuided() {
  const svc = makeService();
  const qs = await svc.guidedQuestions({ date: dateKey() });
  hr();
  console.log('🌱 今天的引导问题:');
  qs.forEach((q, i) => console.log(`   ${i + 1}. ${q}`));
  hr();
}

function demoEntries() {
  const today = dateKey();
  return [
    makeEntry(addDays(today, -5), [
      { text: '读完《活出意义来》第三章', category: 'learning', magnitude: 2 },
      { text: '晚饭后散步半小时', category: 'health', magnitude: 1 },
    ]),
    makeEntry(addDays(today, -4), [
      { text: '终于把拖了两周的报告交了', category: 'work', magnitude: 3 },
    ]),
    makeEntry(addDays(today, -3), [
      { text: '给好久没联系的朋友发了消息', category: 'relationship', magnitude: 1 },
    ]),
    makeEntry(addDays(today, -1), [
      { text: '早睡了,十一点前躺下', category: 'habit', magnitude: 2 },
      { text: '难过但没有内耗太久', category: 'mindset', magnitude: 2 },
    ]),
    makeEntry(today, [{ text: '写了今天的第一条进步记录', category: 'creativity', magnitude: 1 }]),
  ];
}

async function cmdReview(period: 'week' | 'month') {
  const svc = makeService();
  const logs = buildDailyLogs(demoEntries());
  const r = await svc.review({ period, rangeLabel: '(demo)', logs });
  hr();
  console.log(`📖 ${r.title}`);
  console.log(r.narrative);
  if (r.highlights.length) {
    console.log('高光:');
    r.highlights.forEach((h) => console.log(`   ✦ ${h}`));
  }
  console.log(`🌿 建议:${r.suggestion}`);
  hr();
}

function cmdDemo() {
  const entries = demoEntries();
  const logs = buildDailyLogs(entries);
  const streak = streakFromEntries(entries, dateKey());
  hr();
  console.log(`🔥 连续 ${streak.current} 天 / 最长 ${streak.longest} 天`);
  console.log('每日:');
  for (const l of logs) {
    console.log(`   ${l.date}  ${l.score}分  ${l.pointCount}个进步`);
  }
  hr();
}

/** 会员权益:离线确定性验证读写 + 到期判定(每次调用作用于全新免费态,自包含)。 */
async function cmdEntitlement(args: string[]) {
  const repo = createInMemoryRepository();
  const now = new Date().toISOString();
  const sub = args[0] ?? 'show';

  if (sub === 'grant') {
    const plan: PlanId = args[1] === 'monthly' ? 'monthly' : 'yearly';
    const d = new Date();
    if (plan === 'yearly') d.setFullYear(d.getFullYear() + 1);
    else d.setMonth(d.getMonth() + 1);
    await repo.writeEntitlement(grantPro('dev', d.toISOString(), now));
    console.log(`已授予 ${plan === 'yearly' ? '年度' : '月度'} 会员(source=dev)`);
  } else if (sub === 'revoke') {
    await repo.writeEntitlement(toFree(now));
    console.log('已重置为免费');
  }

  const ent = await repo.getEntitlement(); // 读回:证明落库/清洗往返
  const features: Feature[] = ['graphFullHistory', 'connectionInsight', 'deepReview', 'dataExport'];
  console.log('———');
  console.log('状态:', describeEntitlement(ent, now));
  console.log('isPro:', isPro(ent, now));
  console.log('到期:', ent.expiresAt ?? '永久');
  console.log('四道墙:');
  for (const f of features) console.log(`  ${f}: ${canUse(f, ent, now) ? '✅ 可用' : '🔒 会员'}`);
  // 到期判定演示:把 now 拨到到期之后,应降级
  if (ent.expiresAt) {
    const after = new Date(new Date(ent.expiresAt).getTime() + 1000).toISOString();
    console.log('到期后 isPro:', isPro(ent, after), '(应为 false)');
  }
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  switch (cmd) {
    case 'analyze':
      return cmdAnalyze(rest.join(' '));
    case 'wiki':
      return cmdWiki(rest.join(' '));
    case 'coach':
      return rest.length ? cmdCoach(rest.join(' ')) : cmdCoachRepl();
    case 'guided':
      return cmdGuided();
    case 'review':
      return cmdReview(rest[0] === 'month' ? 'month' : 'week');
    case 'entitlement':
      return cmdEntitlement(rest);
    case 'demo':
      return cmdDemo();
    case 'seed-json':
      // 打印 demo 记录的 JSON,用于注入 web localStorage 做可视化截图
      return void console.log(JSON.stringify(demoEntries()));
    default:
      console.log(
        '命令: analyze "文字" | wiki "文字" | coach "文字" | guided | review [week|month] | entitlement [show|grant [yearly|monthly]|revoke] | demo',
      );
  }
}

main().catch((e) => {
  console.error('CLI 出错:', e);
  process.exit(1);
});
