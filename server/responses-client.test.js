import assert from 'node:assert/strict';
import test from 'node:test';
import {
  authorizationValue,
  buildResponsesRequest,
  CODEX_REQUEST_TEMPLATE,
  requestResponses,
} from './responses-client.js';

const IDS = ['session-id', 'turn-id', 'installation-id'];
const NOW = 1_785_000_000_123;

function deterministicOptions() {
  const ids = [...IDS];
  return {
    createId: () => ids.shift(),
    now: () => NOW,
  };
}

test('builds a Codex request from the bundled capture template', async () => {
  const originalTemplate = structuredClone(CODEX_REQUEST_TEMPLATE);
  const controller = new AbortController();
  const request = buildResponsesRequest({
    apiKey: 'test-key',
    baseUrl: 'https://code.nextcloud.games/',
    messages: [
      { role: 'user', content: '我的项目代号是 Atlas。' },
      { role: 'assistant', content: '我会在当前对话中记住。' },
      { role: 'user', content: '项目代号是什么？' },
    ],
    model: 'gpt-5.6-luna',
    reasoningEffort: 'high',
    signal: controller.signal,
    ...deterministicOptions(),
  });

  assert.equal(request.url, 'https://code.nextcloud.games/responses');
  assert.equal(request.method, 'POST');
  assert.equal(request.signal.aborted, false);
  controller.abort();
  assert.equal(request.signal.aborted, true);
  assert.equal(request.headers.get('accept'), 'text/event-stream');
  assert.equal(request.headers.get('authorization'), 'Bearer test-key');
  assert.equal(request.headers.get('content-type'), 'application/json');
  assert.equal(request.headers.get('originator'), 'codex_exec');
  assert.equal(request.headers.get('x-codex-beta-features'), 'remote_compaction_v2');
  assert.equal(request.headers.get('x-client-request-id'), 'session-id');
  assert.equal(request.headers.get('session-id'), 'session-id');
  assert.equal(request.headers.get('thread-id'), 'session-id');
  assert.equal(request.headers.get('x-codex-window-id'), 'session-id:0');

  const body = await request.json();
  assert.equal(body.model, 'gpt-5.6-luna');
  assert.deepEqual(body.reasoning, { effort: 'high', context: 'all_turns' });
  assert.equal(body.prompt_cache_key, 'session-id');
  assert.deepEqual(body.input, [
    {
      type: 'message',
      role: 'user',
      content: [{ type: 'input_text', text: '我的项目代号是 Atlas。' }],
    },
    {
      type: 'message',
      role: 'assistant',
      content: [{ type: 'output_text', text: '我会在当前对话中记住。' }],
    },
    {
      type: 'message',
      role: 'user',
      content: [{ type: 'input_text', text: '项目代号是什么？' }],
    },
  ]);

  const metadata = JSON.parse(request.headers.get('x-codex-turn-metadata'));
  assert.deepEqual(metadata, {
    installation_id: 'installation-id',
    session_id: 'session-id',
    thread_id: 'session-id',
    turn_id: 'turn-id',
    window_id: 'session-id:0',
    request_kind: 'turn',
    thread_source: 'user',
    sandbox: 'seatbelt',
    turn_started_at_unix_ms: NOW,
  });
  assert.deepEqual(body.client_metadata, {
    'x-codex-turn-metadata': JSON.stringify(metadata),
    session_id: 'session-id',
    thread_id: 'session-id',
    'x-codex-installation-id': 'installation-id',
    turn_id: 'turn-id',
    'x-codex-window-id': 'session-id:0',
  });
  assert.deepEqual(CODEX_REQUEST_TEMPLATE, originalTemplate);
});

test('sends a Request constructed from the embedded template', async () => {
  let sentRequest;
  const response = new Response(null, { status: 200 });
  const result = await requestResponses({
    apiKey: 'Bearer test-key',
    baseUrl: 'https://example.com/openai',
    messages: [{ role: 'user', content: '你好' }],
    model: 'gpt-5.6-sol',
    reasoningEffort: 'xhigh',
    fetchRequest: async (request) => {
      sentRequest = request;
      return response;
    },
    ...deterministicOptions(),
  });

  assert.equal(result, response);
  assert.ok(sentRequest instanceof Request);
  assert.equal(sentRequest.url, 'https://example.com/openai/responses');
  assert.equal(sentRequest.headers.get('authorization'), 'Bearer test-key');
});

test('normalizes API key authorization and validates the template', () => {
  assert.equal(authorizationValue('test-key'), 'Bearer test-key');
  assert.equal(authorizationValue('Bearer test-key'), 'Bearer test-key');
  assert.equal(authorizationValue('  bearer test-key  '), 'bearer test-key');
  assert.throws(
    () =>
      buildResponsesRequest({
        apiKey: 'test-key',
        messages: [{ role: 'user', content: '你好' }],
        requestTemplate: { phase: 'response', body: {} },
      }),
    /request template must contain one request record/,
  );
});
