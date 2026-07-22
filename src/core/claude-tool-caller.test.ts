import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ClaudeToolCaller } from './claude-tool-caller';
import { COACH_TOOLS } from './coach-tools';

type Captured = { body?: Record<string, unknown> };

/** 假 fetch:捕获请求体,返回预设 JSON。不碰网络。 */
function fakeFetch(cap: Captured, responseJson: unknown, ok = true, status = 200): typeof fetch {
  return (async (_url: string, init: { body?: unknown }) => {
    cap.body = JSON.parse(String(init.body)) as Record<string, unknown>;
    return {
      ok,
      status,
      json: async () => responseJson,
      text: async () => JSON.stringify(responseJson),
    };
  }) as unknown as typeof fetch;
}

test('解析 tool_use 响应 → tool_calls;请求带教练人设与工具 schema', async () => {
  const cap: Captured = {};
  const caller = new ClaudeToolCaller({
    apiKey: 'k',
    fetchImpl: fakeFetch(cap, {
      content: [
        { type: 'text', text: '让我记一下' },
        { type: 'tool_use', id: 'tu_1', name: 'saveProgress', input: { text: '跑步5公里' } },
      ],
    }),
  });

  const step = await caller.next(
    [{ role: 'user', content: '帮我记:跑步5公里' }],
    COACH_TOOLS,
    { streakCurrent: 3 },
  );

  assert.equal(step.kind, 'tool_calls');
  if (step.kind === 'tool_calls') {
    assert.equal(step.calls[0].name, 'saveProgress');
    assert.deepEqual(step.calls[0].args, { text: '跑步5公里' });
    assert.equal(step.text, '让我记一下');
  }
  // 请求体:system 首段是教练人设;tools 的 parameters 映射到 input_schema
  const system = cap.body?.system as { text: string }[];
  assert.ok(String(system[0].text).includes('进步教练'));
  const tools = cap.body?.tools as { name: string; input_schema: unknown }[];
  assert.equal(tools[0].name, 'saveProgress');
  assert.ok(tools[0].input_schema);
});

test('解析纯文本响应 → final', async () => {
  const cap: Captured = {};
  const caller = new ClaudeToolCaller({
    apiKey: 'k',
    fetchImpl: fakeFetch(cap, { content: [{ type: 'text', text: '你今天已经很棒了。' }] }),
  });
  const step = await caller.next([{ role: 'user', content: '嗨' }], COACH_TOOLS);
  assert.equal(step.kind, 'final');
  if (step.kind === 'final') assert.equal(step.text, '你今天已经很棒了。');
});

test('把 tool_use / tool_result turn 映射成 Anthropic content 块', async () => {
  const cap: Captured = {};
  const caller = new ClaudeToolCaller({
    apiKey: 'k',
    fetchImpl: fakeFetch(cap, { content: [{ type: 'text', text: '好' }] }),
  });

  await caller.next(
    [
      { role: 'user', content: '记一下跑步' },
      { role: 'tool_use', calls: [{ id: 'tu_1', name: 'saveProgress', args: { text: '跑步' } }] },
      {
        role: 'tool_result',
        results: [
          {
            call: { id: 'tu_1', name: 'saveProgress', args: {} },
            result: { ok: true, summary: '已记录:跑步' },
          },
        ],
      },
    ],
    COACH_TOOLS,
  );

  const msgs = cap.body?.messages as { role: string; content: Record<string, unknown>[] }[];
  // 第2条:assistant + tool_use 块
  assert.equal(msgs[1].role, 'assistant');
  assert.equal(msgs[1].content[0].type, 'tool_use');
  assert.equal(msgs[1].content[0].id, 'tu_1');
  // 第3条:user + tool_result 块,tool_use_id 对应回去
  assert.equal(msgs[2].role, 'user');
  assert.equal(msgs[2].content[0].type, 'tool_result');
  assert.equal(msgs[2].content[0].tool_use_id, 'tu_1');
  assert.equal(msgs[2].content[0].content, '已记录:跑步');
});

test('非 2xx → 抛错(带状态码)', async () => {
  const caller = new ClaudeToolCaller({
    apiKey: 'k',
    fetchImpl: fakeFetch({}, { error: 'nope' }, false, 401),
  });
  await assert.rejects(
    () => caller.next([{ role: 'user', content: 'x' }], COACH_TOOLS),
    /Claude API 401/,
  );
});

test('注入 context.now → system 里带当前时间', async () => {
  const cap: Captured = {};
  const caller = new ClaudeToolCaller({
    apiKey: 'k',
    fetchImpl: fakeFetch(cap, { content: [{ type: 'text', text: '好' }] }),
  });
  await caller.next([{ role: 'user', content: '今天几号?' }], COACH_TOOLS, {
    now: '2026-07-04(周六)15:30',
  });
  const joined = (cap.body?.system as { text: string }[]).map((s) => s.text).join('\n');
  assert.ok(joined.includes('当前时间'));
  assert.ok(joined.includes('2026-07-04'));
});
