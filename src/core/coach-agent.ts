/**
 * 进步教练 Agent 引擎:跑「工具调用循环」,让模型自己决定何时读/写记录。
 *
 * 与 docs/coach-agent-b1-spec.md 的**关键差异**:写操作走「AI 决定」——引擎不设确认闸,
 * 模型决定调 write 工具就直接执行;UI 可据事件里的 write 标记做「已记录 · 撤销」的事后兜底。
 *
 * 铁律:纯 TS、零 RN/Expo 依赖、相对引用、能在 Node 跑测试;引擎自己**绝不碰**存储/网络/时钟——
 * 「存/查」只走注入的 ToolExecutor,「调模型」只走注入的 ToolModelCaller。id/时间戳由它们提供。
 */
import type { ChatContext, ChatMessage } from './analyzer';
import type { CoachToolName, CoachToolSpec } from './coach-tools';

export type ToolCall = { id: string; name: CoachToolName; args: Record<string, unknown> };
export type ToolResult = { ok: boolean; summary: string; data?: unknown }; // summary 要短(回喂模型,省 token)
export type ToolExchange = { call: ToolCall; result: ToolResult };

/** 引擎维护的、供应商中立的对话记录;caller 负责映射成具体供应商格式(如 Claude 的 tool_use/tool_result)。 */
export type CoachTurn =
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string }
  | { role: 'tool_use'; text?: string; calls: ToolCall[] }
  | { role: 'tool_result'; results: ToolExchange[] };

/** 真正干活:存/查。引擎不实现,由 CLI(内存)/ App(app-context)注入。 */
export interface ToolExecutor {
  execute(call: ToolCall): Promise<ToolResult>;
}

/** 模型的下一步:要么终答收尾,要么请求调若干工具。 */
export type ModelStep =
  | { kind: 'final'; text: string }
  | { kind: 'tool_calls'; text?: string; calls: ToolCall[] };

/** 调模型抽象(先只 Claude 实现;以后加 DeepSeek 只多一个实现)。 */
export interface ToolModelCaller {
  next(turns: CoachTurn[], tools: CoachToolSpec[], context?: ChatContext): Promise<ModelStep>;
}

/** 对外事件(供 UI 渲染 + 日志)。**无确认事件**——写由 AI 决定。 */
export type CoachEvent =
  | { type: 'assistant'; text: string }
  | { type: 'tool_call'; call: ToolCall }
  | { type: 'tool_result'; call: ToolCall; result: ToolResult; write: boolean };

export type CoachRunInput = { messages: ChatMessage[]; context?: ChatContext };
export type CoachRunOutput = { finalText: string; events: CoachEvent[] };

/** maxSteps 到顶、模型仍不肯收尾时的兜底收尾语(温暖、不突兀)。 */
const CLOSING_FALLBACK = '先聊到这儿,我都记下了,我们下次接着说。';

export class CoachAgent {
  private readonly caller: ToolModelCaller;
  private readonly executor: ToolExecutor;
  private readonly tools: CoachToolSpec[];
  private readonly maxSteps: number;

  constructor(deps: {
    caller: ToolModelCaller;
    executor: ToolExecutor;
    tools: CoachToolSpec[];
    maxSteps?: number; // 默认 5,防跑飞/控成本
  }) {
    this.caller = deps.caller;
    this.executor = deps.executor;
    this.tools = deps.tools;
    this.maxSteps = deps.maxSteps ?? 5;
  }

  async run(input: CoachRunInput, onEvent?: (e: CoachEvent) => void): Promise<CoachRunOutput> {
    const events: CoachEvent[] = [];
    const emit = (e: CoachEvent) => {
      events.push(e);
      onEvent?.(e);
    };
    const turns: CoachTurn[] = input.messages.map((m) => ({ role: m.role, content: m.content }));

    for (let step = 0; step < this.maxSteps; step++) {
      const s = await this.caller.next(turns, this.tools, input.context);
      if (s.kind === 'final') {
        emit({ type: 'assistant', text: s.text });
        return { finalText: s.text, events };
      }

      // tool_calls:AI 决定调工具 → 直接执行(无确认闸)
      if (s.text) emit({ type: 'assistant', text: s.text });
      turns.push({ role: 'tool_use', text: s.text, calls: s.calls });

      const results: ToolExchange[] = [];
      for (const call of s.calls) {
        emit({ type: 'tool_call', call });
        const write = this.tools.find((t) => t.name === call.name)?.write ?? false;
        let result: ToolResult;
        try {
          result = await this.executor.execute(call);
        } catch (e) {
          result = { ok: false, summary: `操作没成功:${(e as Error).message}` };
        }
        emit({ type: 'tool_result', call, result, write });
        results.push({ call, result });
      }
      turns.push({ role: 'tool_result', results });
    }

    // 到顶还在要工具:给模型最后一次机会出一句收尾文本(别硬生生断掉)
    const nudge: CoachTurn = {
      role: 'user',
      content: '(先收个尾,用一句温暖的话总结,不要再调用工具)',
    };
    const wrap = await this.caller.next([...turns, nudge], this.tools, input.context);
    const finalText = wrap.kind === 'final' ? wrap.text : CLOSING_FALLBACK;
    emit({ type: 'assistant', text: finalText });
    return { finalText, events };
  }
}
