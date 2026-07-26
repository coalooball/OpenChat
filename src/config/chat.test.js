import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_COMPACT_SETTINGS,
  getCompactedMessageCount,
  normalizeCompactSettings,
  normalizeMessage,
  toRequestMessages,
} from './chat.js';

test('normalizes a legacy assistant response into its first variant', () => {
  assert.deepEqual(
    normalizeMessage({ id: 'assistant-1', role: 'assistant', content: 'First answer' }),
    {
      id: 'assistant-1',
      role: 'assistant',
      content: 'First answer',
      variants: [{ id: 'assistant-1', content: 'First answer' }],
      activeVariantId: 'assistant-1',
    },
  );
});

test('normalizes user-configurable compact thresholds', () => {
  assert.deepEqual(
    normalizeCompactSettings({ triggerMode: 'tokens', turnThreshold: 20, tokenThreshold: 48_000 }),
    { triggerMode: 'tokens', turnThreshold: 20, tokenThreshold: 48_000 },
  );
  assert.deepEqual(
    normalizeCompactSettings({ triggerMode: 'unknown', turnThreshold: 1, tokenThreshold: 42 }),
    DEFAULT_COMPACT_SETTINGS,
  );
});

test('only uses a valid compacted prefix when a summary exists', () => {
  const history = [{ role: 'user', content: 'Hello' }];
  assert.equal(
    getCompactedMessageCount(
      { contextSummary: 'Greeting recorded', compactedMessageCount: 1 },
      history,
    ),
    1,
  );
  assert.equal(getCompactedMessageCount({ compactedMessageCount: 1 }, history), 0);
  assert.equal(
    getCompactedMessageCount({ contextSummary: 'Invalid', compactedMessageCount: 2 }, history),
    0,
  );
});

test('sends the selected response variant as conversation context', () => {
  const messages = [
    { id: 'user-1', role: 'user', content: 'Pick one' },
    {
      id: 'assistant-1',
      role: 'assistant',
      content: 'stale value',
      variants: [
        { id: 'response-1', content: 'Answer one' },
        { id: 'response-2', content: 'Answer two' },
      ],
      activeVariantId: 'response-2',
    },
    { id: 'user-2', role: 'user', content: 'Continue' },
  ];

  assert.deepEqual(toRequestMessages(messages), [
    { role: 'user', content: 'Pick one' },
    { role: 'assistant', content: 'Answer two' },
    { role: 'user', content: 'Continue' },
  ]);
});
