import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CoachAgent,
  type CoachEvent,
  type ModelStep,
  type ToolCall,
  type ToolExecutor,
  type ToolModelCaller,
  type ToolResult,
} from './coach-agent';
import { COACH_TOOLS, type CoachToolName } from './coach-tools';

// 脚本化的假模型:按「第几次被调用」返回预设步骤,越界则重复最后一步。确定性、零网络。
class FakeCaller implements ToolModelCaller {
  calls = 0;
  constructor(private readonly script: ModelStep[]) {}
  async next(): Promise<ModelStep> {
    const i = Math.min(this.calls, this.script.length - 1);
    this.calls++;
    return this.script[i];
  }
}

// 内存执行器:记下所有被执行的 call,可断言「写有没有真的发生」。
class FakeExecutor implements ToolExecutor {
  executed: ToolCall[] = [];
  async execute(call: ToolCall): Promise<ToolResult> {
    this.executed.push(call);
    if (call.name === 'saveProgress') {
      return { ok: true, summary: `已记录:${String((call.args as { text?: string }).text ?? '')}` };
    }
    return { ok: true, summary: '查到 3 条相关记录' };
  }
}

const call = (name: CoachToolName, args: Record<string, unknown> = {}): ToolCall => ({
  id: 't1',
  name,
  args,
});

const trOf = (out: { events: CoachEvent[] }) =>
  out.events.find((e): e is Extract<CoachEvent, { type: 'tool_result' }> => e.type === 'tool_result');

test('AI 决定写:调 saveProgress 直接执行(无确认闸),结果回喂后出终答', async () => {
  const caller = new FakeCaller([
    { kind: 'tool_calls', calls: [call('saveProgress', { text: '今天跑了5公里' })] },
    { kind: 'final', text: '已经帮你记下跑步这件事啦。' },
  ]);
  const exec = new FakeExecutor();
  const agent = new CoachAgent({ caller, executor: exec, tools: COACH_TOOLS });

  const out = await agent.run({ messages: [{ role: 'user', content: '帮我记一笔:今天跑了5公里' }] });

  assert.equal(exec.executed.length, 1); // 写真的执行了(没有被确认闸拦下)
  assert.equal(exec.executed[0].name, 'saveProgress');
  assert.equal(out.finalText, '已经帮你记下跑步这件事啦。');
  assert.equal(trOf(out)?.write, true); // 写事件带 write=true(供 UI 做「撤销」)
});

test('读工具 queryRecords:执行、write=false、不写库语义', async () => {
  const caller = new FakeCaller([
    { kind: 'tool_calls', calls: [call('queryRecords', { period: 'month', theme: '跑步' })] },
    { kind: 'final', text: '这个月你跑了很多次,很稳。' },
  ]);
  const exec = new FakeExecutor();
  const agent = new CoachAgent({ caller, executor: exec, tools: COACH_TOOLS });

  const out = await agent.run({ messages: [{ role: 'user', content: '这个月跑步的进步?' }] });

  assert.equal(exec.executed[0].name, 'queryRecords');
  assert.equal(trOf(out)?.write, false);
});

test('final 直接返回:不调任何工具', async () => {
  const caller = new FakeCaller([{ kind: 'final', text: '你好呀,今天想聊点什么?' }]);
  const exec = new FakeExecutor();
  const agent = new CoachAgent({ caller, executor: exec, tools: COACH_TOOLS });

  const out = await agent.run({ messages: [{ role: 'user', content: '你好' }] });

  assert.equal(exec.executed.length, 0);
  assert.equal(out.finalText, '你好呀,今天想聊点什么?');
});

test('maxSteps 兜底:模型一直要调工具会被截断并温柔收尾', async () => {
  const caller = new FakeCaller([{ kind: 'tool_calls', calls: [call('queryRecords')] }]); // 永远要工具
  const exec = new FakeExecutor();
  const agent = new CoachAgent({ caller, executor: exec, tools: COACH_TOOLS, maxSteps: 3 });

  const out = await agent.run({ messages: [{ role: 'user', content: 'hi' }] });

  assert.equal(exec.executed.length, 3); // 恰好执行 maxSteps 次,不会无限循环
  assert.ok(out.finalText.length > 0); // 仍给出收尾文本,没有硬断
});

test('确定性:同输入两次,事件序列一致', async () => {
  const script: ModelStep[] = [
    { kind: 'tool_calls', calls: [call('saveProgress', { text: 'a' })] },
    { kind: 'final', text: '好的。' },
  ];
  const runOnce = async () => {
    const out = await new CoachAgent({
      caller: new FakeCaller(script),
      executor: new FakeExecutor(),
      tools: COACH_TOOLS,
    }).run({ messages: [{ role: 'user', content: 'x' }] });
    return out.events.map((e) => e.type).join(',');
  };
  assert.equal(await runOnce(), await runOnce());
});
