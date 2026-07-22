# 07 · 进步教练 Agent

> 「进步教练」从"能聊天"升级成"能自主读写记录的 Agent"。宪法(AI 管语义、代码管结构)见
> [03-ai-design.md](./03-ai-design.md#总纲ai-与代码的分工线本项目宪法)。

## 一句话

一个**工具调用循环**:模型自己决定何时调工具——`saveProgress`(把进步真正记进库)、
`queryRecords`(结构化查已有记录)——**写操作由 AI 决定直接执行(不弹确认),UI 提供事后撤销**。
纯 TS 引擎,靠三根「注入缝」在 CLI(内存自测)和 App(真落库)各接各的。

## 铁律

- **引擎纯 TS、零 RN/Expo 依赖、能在 Node 跑测试**;自己**绝不碰**存储/网络/时钟——都靠注入。
- **AI 决定写、不设确认闸**(替代原招标稿的 `ConfirmWrite`);写事件带 `write` 标记,UI 据此做「撤销」。
- 时间由外部注入(`ChatContext.now`),引擎不生成 → 确定性、可单测。

## 文件地图(按层,🆕 新建 / ✏️ 改动)

### 核心引擎 `src/core/`(纯 TS · 大脑)
| 文件 | 职责 |
|---|---|
| 🆕 `coach-agent.ts` | 引擎:工具循环 + 类型 + `CoachEvent` 事件流 |
| 🆕 `coach-tools.ts` | 两个工具的 schema(`COACH_TOOLS`) |
| 🆕 `coach-query.ts` | `queryProgressSummary`:按 period 切时间范围 + theme 归一匹配(结构化查询,非 RAG) |
| 🆕 `claude-tool-caller.ts` | Claude 的 `ToolModelCaller`(Anthropic tool_use) |
| 🆕 `openai-compatible-tool-caller.ts` | DeepSeek/OpenAI 兼容的 `ToolModelCaller`(tool_calls) |
| ✏️ `analyzer-shared.ts` | `SYSTEM_COACH`(教练人设+工具纪律)、`nowSystemText` |
| ✏️ `analyzer.ts` | `ChatContext.now`(注入当前时间) |
| ✏️ `date.ts` | `describeNow`(当前时间格式化,由调用方提供 Date) |
| 🆕 `positive-reframe.ts` | 正向归 tag(拖延→自律),analyzer 侧兜底 |
| 🆕 `*.test.ts` | `coach-agent` / `coach-query` / 两个 `*-tool-caller` 单测 |

### 装配层 `src/services/`(接 RN)
| 文件 | 职责 |
|---|---|
| 🆕 `coach.ts` | `createCoachCaller(apiKey, settings)`:按供应商造对应 caller(照 `analyzer.ts` 的选择逻辑) |

### 数据上下文 `src/store/`
| 文件 | 职责 |
|---|---|
| ✏️ `app-context.tsx` | `coach(messages, onEvent)`:造真 executor(`saveProgress`→`saveAnalyzedEntry` 真落库、`queryRecords`→`queryProgressSummary` 读真库)+ caller,跑引擎;无 key 退回诚实一句话 |

### 界面 `src/app/`
| 文件 | 职责 |
|---|---|
| ✏️ `chat.tsx` | 聊天页用 `coach()`;渲染工具活动(📝/🔎/✅);写操作后显示「撤销」→ `deleteEntry` |

### 终端自测 `scripts/`(不进 App)
| 文件 | 职责 |
|---|---|
| ✏️ `cli.ts` | `coach "文字"`(单发)/ `coach`(多轮 REPL);内存版 executor。优先 DeepSeek 再 Claude |

## 三根注入缝(引擎逻辑不变,CLI/App 各接各的)

| 缝 | 作用 | CLI 实现 | App 实现 |
|---|---|---|---|
| `ToolModelCaller.next` | 调模型、返回终答或工具请求 | 真 Claude/DeepSeek caller | 同,key 从设置读 |
| `ToolExecutor.execute` | 真干活:存/查 | 内存数组 | `saveAnalyzedEntry` / `repo.getEntries` |
| ~~`ConfirmWrite`~~ | ~~写前确认~~ | **已删——AI 决定,改事后撤销** | 同 |

## 循环(`CoachAgent.run`)

1. `caller.next(turns, tools, context)`
2. `final` → 发 assistant 事件、返回,结束
3. `tool_calls` → 逐个 `executor.execute`(写不拦)→ 发 `tool_result`(带 `write`)→ 结果回喂 turns
4. 回到 1,直到 final 或 `maxSteps`(默认 5,到顶强制收尾)

## 怎么自测

```bash
npm run cli -- coach "帮我记一笔:今天跑步了"   # 单发(有 key 真跑,无 key 离线脚本演示)
npm run cli -- coach                           # 多轮 REPL(记忆累积),需真 key
```
key 走 `.env.local`(gitignored),`cli` 脚本用 `--env-file-if-exists` 自动加载。

## 已知边界 / 后续

- **模型可靠性**:DeepSeek flash 偶尔"该记不记";遇到换 `deepseek-v4-pro` 或 Claude 更稳。
- `app-context.chat()`(旧的无工具聊天)现已无人调用,留存无害,可后续清理。
- 撤销后聊天里"记好啦"仍在(记录已真删),轻微不一致,不影响数据。
