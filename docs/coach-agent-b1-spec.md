# B1 设计需求 · 进步教练 Agent 引擎(独立标定)

> 这是给「手搓/另开会话搓」用的**设计需求文档**,不是最终实现。目标:先把 agent 引擎**独立**做出来、
> 能在**终端(CLI)自跑自测**,证明工具循环 + 确认闸稳了,再由主会话做 B2(接进 App)。
> 只要下面的**接口(seam)**定死,B2 就是纯接线。先读项目 `CLAUDE.md` 与 `docs/03-ai-design.md`。

## 0. 一句话目标
一个**纯 TS**的教练 agent 引擎:跑「工具调用循环」,让模型能**提议调用工具**(存记录、查记录),
**写操作一律先经确认闸**,最终返回教练的回复。零 RN/Expo 依赖,可在 Node 里 CLI 自测。

## 1. 铁律(必须遵守,和项目一致)
- **纯 TS、零 RN/Expo 依赖**,放 `src/core/`,内部相对引用,能在 Node 24 跑测试。
- **不调 `new Date()` / `Math.random()`**:时间戳/id 由注入的执行器或调用方提供(保确定性、可单测)。
- **引擎自己绝不碰存储**:所有"存/改/查"只经**注入的 `ToolExecutor`**。core 保持纯净。
- **写操作(write tool)一律先过确认闸**,引擎不自动执行(用户已定:一律先确认再执行)。
- **离线**:引擎假设有真模型可用(先只做 Claude)。无 key 时不是引擎的事——由上层退回现有 `HeuristicAnalyzer.chat` 的诚实一句话。
- 文案中文、温暖不浮夸(教练人设复用/参考 `analyzer-shared.ts` 的 `SYSTEM_CHAT`)。

## 2. 放置
- `src/core/coach-agent.ts` —— 引擎(循环 + 类型)。
- `src/core/coach-tools.ts` —— 工具 schema 定义(B1 只 2 个)。
- `src/core/claude-tool-caller.ts` —— Claude 版 `ToolModelCaller`(复用 `claude-analyzer.ts` 的 header/fetch/超时套路)。
- 复用:`ChatMessage`/`ChatContext`(`analyzer.ts`)、`chatContextText`(`analyzer-shared.ts`)、`boundFetch`。

## 3. 核心接口(**最重要的部分——B2 全靠这几个缝**)

```ts
// —— 工具定义 ——
export type CoachToolName = 'saveProgress' | 'queryRecords'; // B1 只这两个
export type CoachToolSpec = {
  name: CoachToolName;
  description: string;              // 给模型看的中文说明
  parameters: Record<string, unknown>; // JSON Schema(供 Claude tool input_schema)
  write: boolean;                   // true=写操作,必须过确认闸
};

// —— 一次工具调用 / 结果 ——
export type ToolCall = { id: string; name: CoachToolName; args: Record<string, unknown> };
export type ToolResult = { ok: boolean; summary: string; data?: unknown }; // summary 要短(喂回模型,控 token)

// —— 执行器(引擎不实现,靠注入;CLI 用 in-memory repo 实现,B2 用 app-context 实现)——
export interface ToolExecutor {
  execute(call: ToolCall): Promise<ToolResult>; // 真正干活:存/查
}

// —— 确认闸(引擎不实现,靠注入;CLI=自动 yes/终端 y-n,B2=弹卡片等用户点)——
// 只对 write 工具调用;返回 true 才执行,false 则把"用户拒绝了"喂回模型让它优雅收场。
export type ConfirmWrite = (call: ToolCall) => Promise<boolean>;

// —— 模型调用抽象(先做 Claude;以后加 DeepSeek 只多一个实现)——
export type ModelStep =
  | { kind: 'final'; text: string }              // 模型给最终答复,循环结束
  | { kind: 'tool_calls'; text?: string; calls: ToolCall[] }; // 模型要调工具
export interface ToolModelCaller {
  // 传入完整对话(含之前的 tool 结果)+ 工具清单,返回下一步
  next(messages: ChatMessage[], tools: CoachToolSpec[]): Promise<ModelStep>;
}

// —— 引擎对外事件(供 UI 渲染 + 日志,可读性很重要)——
export type CoachEvent =
  | { type: 'assistant'; text: string }
  | { type: 'awaiting_confirm'; call: ToolCall }
  | { type: 'confirm_result'; call: ToolCall; approved: boolean }
  | { type: 'tool_result'; call: ToolCall; result: ToolResult };

// —— 引擎 ——
export type CoachRunInput = { messages: ChatMessage[]; context?: ChatContext };
export type CoachRunOutput = { finalText: string; events: CoachEvent[] };

export class CoachAgent {
  constructor(deps: {
    caller: ToolModelCaller;
    executor: ToolExecutor;
    confirmWrite: ConfirmWrite;
    tools: CoachToolSpec[];
    maxSteps?: number; // 默认 5,防跑飞/控成本
  });
  run(input: CoachRunInput, onEvent?: (e: CoachEvent) => void): Promise<CoachRunOutput>;
}
```

> 设计要点:**`ToolExecutor` / `ConfirmWrite` / `ToolModelCaller` 是三根注入缝**。CLI 用假的/内存的,
> B2 用真的(app-context 的执行器、确认卡、真 Claude caller)。引擎逻辑一行不用改。

## 4. 循环(引擎行为,必须实现成这样)
1. 调 `caller.next(messages, tools)`。
2. `kind:'final'` → 发 `assistant` 事件、返回 `finalText`,结束。
3. `kind:'tool_calls'` → 对每个 `call`:
   - 找到对应 `ToolSpec`;若 `write===true`:发 `awaiting_confirm` → `await confirmWrite(call)` → 发 `confirm_result`。
     - 拒绝 → `ToolResult{ok:false, summary:'用户取消了这个操作'}`(**不执行**),喂回模型。
   - 读工具或已确认 → `await executor.execute(call)` → 发 `tool_result`。
   - 把「assistant 的 tool 调用」+「tool 结果」按 Claude 的 messages 格式追加进对话。
4. 回到 1,直到 `final` 或达到 `maxSteps`(到顶则强制让模型出一句收尾文本,别硬留在半途)。

## 5. B1 工具集(只做这两个)
- **`saveProgress`**(**write**):`{ text: string; date?: string }`。把一段自由文字记成一条进步。
  - 执行器实现:**走现有管线**——`AnalyzerService.analyze` → `buildEntry`(scoring 确定性)→ 存库(CLI 用 in-memory repo;B2 用 `saveAnalyzedEntry`,顺带触发主题 resync + 成长地图 +N)。
  - `ToolResult.summary` 例:「已记录:跑步5公里、读完一章(共 2 个进步,+8 分)」。
- **`queryRecords`**(read):`{ period?: 'today'|'week'|'month'; theme?: string }`。查回记录/进步点摘要。
  - 执行器实现:从 entries/dailyLogs 过滤,返回**短摘要文本**(别把全量塞回模型)。

## 6. 确认闸协议(和"一律先确认"对齐)
- 引擎遇 write 工具**先发 `awaiting_confirm`、再 `await confirmWrite`**,拿到 true 才 `execute`。
- `ConfirmWrite` 是**异步**的:CLI 里可以是「自动 true」或读 stdin y/n;B2 里是「弹确认卡 → 用户点 → resolve」。
- 这样确认的 UI 形态**不焊进引擎**,B2 想怎么渲染卡片都行。

## 7. 验收方式(B1 做完的标准)
**A) CLI 自跑**——在 `scripts/cli.ts` 加 `coach` 命令(参考现有 `analyze`):
```bash
npm run cli -- coach "帮我记一笔:今天跑步五公里,还读完一章书"
npm run cli -- coach "我这周在跑步上有进步吗?"
```
- 用 `createInMemoryRepository()`(`core/repository.ts`)做**真能存能查**的执行器;
- `confirmWrite` = 打印动作后自动 true(或读 y/n);
- 打印**事件流**(工具调用 / 确认 / 结果 / 最终回复),肉眼可核。
- 有 `ANTHROPIC_API_KEY` 走真 Claude;没有则用**假 caller**(见下)。

**B) 单测(`src/core/coach-agent.test.ts`,node:test)**——用**假的三根缝**,不碰网络:
- `FakeModelCaller`:脚本化返回(先 tool_calls 再 final),验证循环推进。
- 写工具**必过确认闸**:`confirmWrite=()=>false` 时 `execute` **不被调用**,且把取消结果喂回、模型能收尾。
- 读工具**不触发**确认。
- `maxSteps` 上限生效(模型一直要调工具时会被截断并收尾)。
- 确定性:同输入两次事件序列一致。

## 8. B1 **不做**什么(留给 B2 / C)
- 不碰 RN UI、不改 `chat.tsx`、不做确认卡。
- 不做对话持久化(那是 A,我在并行做)。
- 不做 DeepSeek 适配(先只 Claude)。
- 不做 edit/delete/mergeThemes 等工具(那是 C,引擎有了加工具很轻)。

## 9. 嵌入契约(B2 我来做,给你个预告,证明缝对了就够)
B2 只需:①在 `app-context` 实现 `ToolExecutor`(`saveProgress`→`saveAnalyzedEntry`;`queryRecords`→读 entries);
②`confirmWrite`→弹确认卡等用户点;③从当前配置的 key 造 `ClaudeToolCaller`;④把 `CoachEvent` 流渲染进 `chat.tsx`。
**只要 §3 的接口没变,B2 不需要改你写的引擎一行。**

---
**交付给主会话评估时**:请连同 `coach-agent.ts` / `coach-tools.ts` / caller / `coach` CLI 命令 / `coach-agent.test.ts` 一起,
并说明你在 §3 接口上做了哪些调整(如果有)。我会按「铁律符合度 / 缝是否干净可嵌入 / 循环与确认闸正确性 / 测试覆盖」来评估。
