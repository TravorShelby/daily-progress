import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  chatCompletionsEndpoint,
  extractJsonObject,
  OpenAICompatibleAnalyzer,
} from './openai-compatible-analyzer';

type Captured = { url: string; init: RequestInit };

/** content 是模型在 message.content 里返回的(JSON 字符串)。 */
function chatResponse(content: string) {
  return { choices: [{ message: { content } }] };
}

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

function analyzer(fetchImpl: typeof fetch, kind: 'deepseek' | 'custom' = 'deepseek') {
  return new OpenAICompatibleAnalyzer({
    kind,
    apiKey: 'secret',
    baseUrl: 'https://api.deepseek.com',
    model: 'deepseek-chat',
    fetchImpl,
  });
}

test('chatCompletionsEndpoint joins, trims trailing slash, avoids doubling', () => {
  assert.equal(chatCompletionsEndpoint('https://api.deepseek.com'), 'https://api.deepseek.com/chat/completions');
  assert.equal(chatCompletionsEndpoint('https://api.openai.com/v1/'), 'https://api.openai.com/v1/chat/completions');
  assert.equal(
    chatCompletionsEndpoint('https://x.y/v1/chat/completions'),
    'https://x.y/v1/chat/completions',
  );
});

test('extractJsonObject tolerates ```json fences and surrounding prose', () => {
  assert.deepEqual(extractJsonObject('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(extractJsonObject('好的,结果是:{"a":2} 完毕'), { a: 2 });
  assert.deepEqual(extractJsonObject('{"a":3}'), { a: 3 });
});

test('parses message.content JSON and coerces bad category/magnitude/tags', async () => {
  const payload = chatResponse(
    JSON.stringify({
      progressPoints: [
        { text: '读完一章书', category: 'learning', magnitude: 2, tags: ['阅读'] },
        { text: '兜底点', category: 'not-a-category', magnitude: 9, tags: 'oops' },
      ],
      summary: '小结',
      encouragement: '鼓励',
      highlight: '读完一章书',
    }),
  );
  const r = await analyzer(mockFetch(payload)).analyzeEntry({ rawText: '今天读书', date: '2024-03-10' });
  assert.equal(r.progressPoints.length, 2);
  assert.equal(r.progressPoints[1].category, 'life'); // 非法类别 → life
  assert.equal(r.progressPoints[1].magnitude, 1); // 越界 → 1
  assert.deepEqual(r.progressPoints[1].tags, []); // 非数组 → []
  assert.equal(r.summary, '小结');
});

test('sends Bearer auth, json_object response_format, to /chat/completions endpoint', async () => {
  const capture: Captured[] = [];
  const payload = chatResponse(
    JSON.stringify({ progressPoints: [{ text: 'x', category: 'life', magnitude: 1, tags: [] }], summary: 's', encouragement: 'e' }),
  );
  await analyzer(mockFetch(payload, { capture })).analyzeEntry({ rawText: 'hi', date: '2024-03-10' });
  assert.equal(capture[0].url, 'https://api.deepseek.com/chat/completions');
  const headers = capture[0].init.headers as Record<string, string>;
  assert.equal(headers['authorization'], 'Bearer secret');
  const body = JSON.parse(capture[0].init.body as string);
  assert.equal(body.model, 'deepseek-chat');
  assert.equal(body.response_format.type, 'json_object');
  assert.equal(body.messages[0].role, 'system');
  assert.equal(body.messages[1].role, 'user');
});

test('non-2xx throws with provider kind (so service can fall back)', async () => {
  const a = analyzer(mockFetch({ error: 'unauthorized' }, { ok: false, status: 401 }), 'custom');
  await assert.rejects(() => a.analyzeEntry({ rawText: 'x', date: '2024-03-10' }), /custom API 401/);
});

test('empty content throws', async () => {
  const a = analyzer(mockFetch(chatResponse('')));
  await assert.rejects(() => a.analyzeEntry({ rawText: 'x', date: '2024-03-10' }));
});

test('empty progressPoints throws (triggers fallback upstream)', async () => {
  const a = analyzer(
    mockFetch(chatResponse(JSON.stringify({ progressPoints: [], summary: 's', encouragement: 'e' }))),
  );
  await assert.rejects(() => a.analyzeEntry({ rawText: 'x', date: '2024-03-10' }));
});

test('parses guided questions', async () => {
  const a = analyzer(mockFetch(chatResponse(JSON.stringify({ questions: ['Q1', 'Q2', 'Q3'] }))));
  const qs = await a.generateGuidedQuestions({ date: '2024-03-10' });
  assert.deepEqual(qs, ['Q1', 'Q2', 'Q3']);
});

test('parses review', async () => {
  const a = analyzer(
    mockFetch(
      chatResponse(
        JSON.stringify({ title: '本周回顾', narrative: '你这周很努力', highlights: ['h1'], suggestion: '继续' }),
      ),
    ),
  );
  const r = await a.generateReview({ period: 'week', rangeLabel: 'x', logs: [] });
  assert.equal(r.narrative, '你这周很努力');
  assert.deepEqual(r.highlights, ['h1']);
});

test('chat returns plain prose (no json_object) and injects context into system', async () => {
  const capture: Captured[] = [];
  const a = analyzer(mockFetch(chatResponse('继续保持就好,你已经在路上了'), { capture }));
  const reply = await a.chat({
    messages: [{ role: 'user', content: '我有点累' }],
    context: { streakCurrent: 5 },
  });
  assert.equal(reply, '继续保持就好,你已经在路上了');
  const body = JSON.parse(capture[0].init.body as string);
  assert.equal(body.response_format, undefined); // 聊天不是 JSON 模式
  assert.equal(body.messages[0].role, 'system');
  assert.match(body.messages[0].content, /连续记录 5 天/);
  assert.equal(body.messages[1].content, '我有点累');
});
