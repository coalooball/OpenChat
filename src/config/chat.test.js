import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeMessage, toRequestMessages } from './chat.js';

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
