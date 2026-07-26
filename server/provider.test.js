import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractResponseText,
  extractTextDelta,
  isSupportedModel,
  isSupportedReasoningEffort,
  parseSseEvent,
  REASONING_EFFORTS,
  splitSseEvents,
  SUPPORTED_MODELS,
} from './provider.js';

test('allows exactly the four models exposed by the frontend', () => {
  assert.deepEqual(SUPPORTED_MODELS, ['gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-5.6-luna', 'gpt-5.5']);
  assert.equal(isSupportedModel('gpt-5.6-sol'), true);
  assert.equal(isSupportedModel('gpt-4o'), false);
});

test('validates native reasoning effort support by model', () => {
  assert.deepEqual(REASONING_EFFORTS, ['none', 'low', 'medium', 'high', 'xhigh', 'max']);
  assert.equal(isSupportedReasoningEffort('gpt-5.6-sol', 'max'), true);
  assert.equal(isSupportedReasoningEffort('gpt-5.5', 'xhigh'), true);
  assert.equal(isSupportedReasoningEffort('gpt-5.5', 'max'), false);
  assert.equal(isSupportedReasoningEffort('gpt-5.6-terra', 'custom'), false);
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
