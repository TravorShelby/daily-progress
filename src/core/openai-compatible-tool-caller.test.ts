import assert from 'node:assert/strict';
import { test } from 'node:test';
import { COACH_TOOLS } from './coach-tools';
import { OpenAICompatibleToolCaller } from './openai-compatible-tool-caller';

type Captured = { body?: Record<string, unknown> };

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

const cfg = (fetchImpl: typeof fetch) => ({
  apiKey: 'k',
  baseUrl: 'https://api.deepseek.com',
  model: 'deepseek-v4-flash',
  fetchImpl,
});

test('解析 tool_calls 响应 → tool_calls;请求带 OpenAI function 格式与教练人设', async () => {
  const cap: Captured = {};
  const caller = new OpenAICompatibleToolCaller(
    cfg(
      fakeFetch(cap, {
        choices: [
          {
            message: {
              content: null,
              tool_calls: [
                {
                  id: 'call_1',
                  type: 'function',
                  function: { name: 'saveProgress', arguments: '{"text":"跑步5公里"}' },
                },
              ],
            },
          },
        ],
      }),
    ),
  );

  const step = await caller.next([{ role: 'user', content: '记一下跑步' }], COACH_TOOLS, {
    streakCurrent: 3,
  });

  assert.equal(step.kind, 'tool_calls');
  if (step.kind === 'tool_calls') {
    assert.equal(step.calls[0].id, 'call_1');
    assert.equal(step.calls[0].name, 'saveProgress');
    assert.deepEqual(step.calls[0].args, { text: '跑步5公里' }); // arguments 字符串被解析
  }
  // 请求体:system 首条是教练人设;tools 是 OpenAI function 格式
  const msgs = cap.body?.messages as { role: string; content: string }[];
  assert.equal(msgs[0].role, 'system');
  assert.ok(msgs[0].content.includes('进步教练'));
  const tools = cap.body?.tools as { type: string; function: { name: string } }[];
  assert.equal(tools[0].type, 'function');
  assert.equal(tools[0].function.name, 'saveProgress');
});

test('解析纯文本响应 → final', async () => {
  const cap: Captured = {};
  const caller = new OpenAICompatibleToolCaller(
    cfg(fakeFetch(cap, { choices: [{ message: { content: '你今天已经很棒了。' } }] })),
  );
  const step = await caller.next([{ role: 'user', content: '嗨' }], COACH_TOOLS);
  assert.equal(step.kind, 'final');
  if (step.kind === 'final') assert.equal(step.text, '你今天已经很棒了。');
});

test('把 tool_use / tool_result turn 映射成 OpenAI 消息', async () => {
  const cap: Captured = {};
  const caller = new OpenAICompatibleToolCaller(
    cfg(fakeFetch(cap, { choices: [{ message: { content: '好' } }] })),
  );

  await caller.next(
    [
      { role: 'user', content: '记一下跑步' },
      { role: 'tool_use', calls: [{ id: 'call_1', name: 'saveProgress', args: { text: '跑步' } }] },
      {
        role: 'tool_result',
        results: [
          {
            call: { id: 'call_1', name: 'saveProgress', args: {} },
            result: { ok: true, summary: '已记录:跑步' },
          },
        ],
      },
    ],
    COACH_TOOLS,
  );

  const msgs = cap.body?.messages as {
    role: string;
    tool_calls?: { id: string; function: { name: string; arguments: string } }[];
    tool_call_id?: string;
    content?: string;
  }[];
  // msgs[0]=system, [1]=user, [2]=assistant(tool_calls), [3]=tool
  assert.equal(msgs[2].role, 'assistant');
  assert.equal(msgs[2].tool_calls?.[0].id, 'call_1');
  assert.equal(msgs[2].tool_calls?.[0].function.arguments, '{"text":"跑步"}'); // args → JSON 字符串
  assert.equal(msgs[3].role, 'tool');
  assert.equal(msgs[3].tool_call_id, 'call_1');
  assert.equal(msgs[3].content, '已记录:跑步');
});

test('非 2xx → 抛错(带状态码)', async () => {
  const caller = new OpenAICompatibleToolCaller(
    cfg(fakeFetch({}, { error: 'nope' }, false, 401)),
  );
  await assert.rejects(
    () => caller.next([{ role: 'user', content: 'x' }], COACH_TOOLS),
    /deepseek API 401/,
  );
});
