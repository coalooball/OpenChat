import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createResponsesBody,
  createResponsesUrl,
  extractResponseText,
  extractTextDelta,
  isSupportedModel,
  isSupportedReasoningEffort,
  parseSseEvent,
  REASONING_EFFORTS,
  splitSseEvents,
  SUPPORTED_MODELS,
} from './provider.js';

test('creates the Responses endpoint from the configured base URL', () => {
  assert.equal(
    createResponsesUrl('https://code.nextcloud.games'),
    'https://code.nextcloud.games/v1/responses',
  );
  assert.equal(
    createResponsesUrl('https://example.com/openai/v1/'),
    'https://example.com/openai/v1/responses',
  );
});

test('preserves the full ordered context with the selected model and reasoning effort', () => {
  const messages = [
    { role: 'user', content: '我的项目代号是 Atlas。' },
    { role: 'assistant', content: '我会在当前对话中记住。' },
    { role: 'user', content: '项目代号是什么？' },
  ];
  const body = createResponsesBody(messages, 'gpt-5.6-luna', 'high');

  assert.deepEqual(body, {
    model: 'gpt-5.6-luna',
    reasoning: { effort: 'high' },
    input: messages,
    stream: true,
  });
});

test('allows exactly the four models exposed by the frontend', () => {
  assert.deepEqual(SUPPORTED_MODELS, ['gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-5.6-luna', 'gpt-5.5']);
  assert.equal(isSupportedModel('gpt-5.6-sol'), true);
  assert.equal(isSupportedModel('gpt-4o'), false);
  assert.throws(() => createResponsesBody([], 'gpt-4o', 'medium'), /Unsupported model/);
});

test('validates native reasoning effort support by model', () => {
  assert.deepEqual(REASONING_EFFORTS, ['none', 'low', 'medium', 'high', 'xhigh', 'max']);
  assert.equal(isSupportedReasoningEffort('gpt-5.6-sol', 'max'), true);
  assert.equal(isSupportedReasoningEffort('gpt-5.5', 'xhigh'), true);
  assert.equal(isSupportedReasoningEffort('gpt-5.5', 'max'), false);
  assert.equal(isSupportedReasoningEffort('gpt-5.6-terra', 'custom'), false);
  assert.throws(() => createResponsesBody([], 'gpt-5.5', 'max'), /Unsupported reasoning effort/);
});

test('parses split SSE events and extracts text deltas', () => {
  const firstChunk =
    'event: response.output_text.delta\r\ndata: {"type":"response.output_text.delta","delta":"你"}\r\n\r\ndata: {"type":"response.output';
  const first = splitSseEvents(firstChunk);
  assert.equal(extractTextDelta(parseSseEvent(first.events[0])), '你');

  const second = splitSseEvents(`${first.remainder}_text.delta","delta":"好"}\n\n`);
  assert.equal(extractTextDelta(parseSseEvent(second.events[0])), '好');
});

test('extracts text from a completed Responses payload', () => {
  assert.equal(
    extractResponseText({
      output: [{ type: 'message', content: [{ type: 'output_text', text: '完成' }] }],
    }),
    '完成',
  );
});
