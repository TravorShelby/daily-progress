import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ClaudeAnalyzer } from './claude-analyzer';

type Captured = { url: string; init: RequestInit };

function mockFetch(
  payload: unknown,
  opts: { ok?: boolean; status?: number; capture?: Captured[] } = {},
): typeof fetch {
  const { ok = true, status = 200, capture } = opts;
  return (async (url: string, init: RequestInit) => {
    capture?.push({ url, init });
    return {
      ok,
      status,
      json: async () => payload,
      text: async () => JSON.stringify(payload),
    } as Response;
  }) as unknown as typeof fetch;
}

function toolResponse(name: string, input: unknown) {
  return { content: [{ type: 'tool_use', name, input }] };
}

test('parses tool_use and coerces bad category/magnitude/tags', async () => {
  const payload = toolResponse('record_analysis', {
    progressPoints: [
      { text: '读完一章书', category: 'learning', magnitude: 2, tags: ['阅读'] },
      { text: '兜底点', category: 'not-a-category', magnitude: 9, tags: 'oops' },
    ],
    summary: '小结',
    encouragement: '鼓励',
    highlight: '读完一章书',
  });
  const a = new ClaudeAnalyzer({ apiKey: 'k', fetchImpl: mockFetch(payload) });
  const r = await a.analyzeEntry({ rawText: '今天读书', date: '2024-03-10' });
  assert.equal(r.progressPoints.length, 2);
  assert.equal(r.progressPoints[1].category, 'life'); // 非法类别 → life
  assert.equal(r.progressPoints[1].magnitude, 1); // 越界 → 1
  assert.deepEqual(r.progressPoints[1].tags, []); // 非数组 → []
  assert.equal(r.summary, '小结');
});

test('sends prompt-cached system block and direct-browser header when enabled', async () => {
  const capture: Captured[] = [];
  const payload = toolResponse('record_analysis', {
    progressPoints: [{ text: 'x', category: 'life', magnitude: 1, tags: [] }],
    summary: 's',
    encouragement: 'e',
  });
  const a = new ClaudeAnalyzer({
    apiKey: 'secret',
    directBrowserAccess: true,
    fetchImpl: mockFetch(payload, { capture }),
  });
  await a.analyzeEntry({ rawText: 'hi', date: '2024-03-10' });
  const body = JSON.parse(capture[0].init.body as string);
  assert.equal(body.system[0].cache_control.type, 'ephemeral');
  assert.equal(body.tool_choice.name, 'record_analysis');
  const headers = capture[0].init.headers as Record<string, string>;
  assert.equal(headers['x-api-key'], 'secret');
  assert.equal(headers['anthropic-dangerous-direct-browser-access'], 'true');
});

test('non-2xx response throws (so service can fall back)', async () => {
  const a = new ClaudeAnalyzer({
    apiKey: 'k',
    fetchImpl: mockFetch({ error: 'unauthorized' }, { ok: false, status: 401 }),
  });
  await assert.rejects(() => a.analyzeEntry({ rawText: 'x', date: '2024-03-10' }), /401/);
});

test('missing tool_use block throws', async () => {
  const a = new ClaudeAnalyzer({
    apiKey: 'k',
    fetchImpl: mockFetch({ content: [{ type: 'text', text: 'no tool' }] }),
  });
  await assert.rejects(() => a.analyzeEntry({ rawText: 'x', date: '2024-03-10' }));
});

test('empty progressPoints throws (triggers fallback upstream)', async () => {
  const a = new ClaudeAnalyzer({
    apiKey: 'k',
    fetchImpl: mockFetch(
      toolResponse('record_analysis', { progressPoints: [], summary: 's', encouragement: 'e' }),
    ),
  });
  await assert.rejects(() => a.analyzeEntry({ rawText: 'x', date: '2024-03-10' }));
});

test('parses guided questions', async () => {
  const a = new ClaudeAnalyzer({
    apiKey: 'k',
    fetchImpl: mockFetch(
      toolResponse('record_questions', { questions: ['Q1', 'Q2', 'Q3'] }),
    ),
  });
  const qs = await a.generateGuidedQuestions({ date: '2024-03-10' });
  assert.deepEqual(qs, ['Q1', 'Q2', 'Q3']);
});

test('chat returns text reply, caches system, injects context as 2nd system block', async () => {
  const capture: Captured[] = [];
  const a = new ClaudeAnalyzer({
    apiKey: 'k',
    fetchImpl: mockFetch({ content: [{ type: 'text', text: '你今天已经做得很好了' }] }, { capture }),
  });
  const reply = await a.chat({
    messages: [{ role: 'user', content: '我有点累' }],
    context: { streakCurrent: 5 },
  });
  assert.equal(reply, '你今天已经做得很好了');
  const body = JSON.parse(capture[0].init.body as string);
  assert.equal(body.messages[0].content, '我有点累');
  assert.equal(body.system[0].cache_control.type, 'ephemeral'); // 教练设定可缓存
  assert.match(body.system[1].text, /连续记录 5 天/); // 个人语境作第二个 system block
  assert.equal(body.tool_choice, undefined); // 聊天不强制工具
});

test('chat throws on empty reply (so service can fall back)', async () => {
  const a = new ClaudeAnalyzer({
    apiKey: 'k',
    fetchImpl: mockFetch({ content: [{ type: 'text', text: '' }] }),
  });
  await assert.rejects(() => a.chat({ messages: [{ role: 'user', content: 'x' }] }));
});
