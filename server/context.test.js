import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildContextWindow,
  compactContext,
  createSummaryChunks,
  estimateMessagesTokens,
  isContextLimitError,
  planCompaction,
  requestWithContextLimitRetry,
} from './context.js';

function turns(count) {
  return Array.from({ length: count }, (_, index) => [
    { role: 'user', content: `Question ${index + 1}` },
    { role: 'assistant', content: `Answer ${index + 1}` },
  ]).flat();
}

test('automatically compacts after the configured number of completed turns', () => {
  const messages = [...turns(12), { role: 'user', content: 'Latest question' }];
  assert.deepEqual(planCompaction({ messages, autoCompactTurns: 12, recentTurnsToKeep: 4 }), {
    shouldCompact: true,
    coveredMessageCount: 16,
    completedTurns: 12,
    estimatedTokens: estimateMessagesTokens(messages),
  });
  assert.equal(
    planCompaction({ messages: turns(11), autoCompactTurns: 12, recentTurnsToKeep: 4 })
      .shouldCompact,
    false,
  );
});

test('supports a user-selected estimated-token trigger', () => {
  const messages = turns(2).map((message) => ({ ...message, content: message.content.repeat(30) }));
  const estimatedTokens = estimateMessagesTokens(messages);
  const result = planCompaction({
    messages,
    triggerMode: 'tokens',
    autoCompactTokenThreshold: estimatedTokens,
    recentTurnsToKeep: 4,
  });

  assert.equal(result.shouldCompact, true);
  assert.equal(result.coveredMessageCount, 2);
  assert.equal(result.estimatedTokens, estimatedTokens);
});

test('manual compaction covers every completed turn but not a pending user message', () => {
  const messages = [...turns(2), { role: 'user', content: 'Pending' }];
  assert.deepEqual(planCompaction({ messages, force: true }), {
    shouldCompact: true,
    coveredMessageCount: 4,
    completedTurns: 2,
    estimatedTokens: estimateMessagesTokens(messages),
  });
});

test('builds a bounded sliding window with summary and coherent recent turns', () => {
  const result = buildContextWindow({
    messages: turns(8),
    contextSummary: 'The user is working on Atlas.',
    tokenBudget: 45,
  });

  assert.ok(result.droppedMessageCount > 0);
  assert.equal(result.messages[0].role, 'assistant');
  assert.match(result.messages[0].content, /Earlier conversation summary/);
  assert.equal(result.messages[1].role, 'user');
  assert.ok(result.estimatedTokens <= 45);
  assert.equal(result.messages.at(-1).content, 'Answer 8');
});

test('truncates one oversized latest message instead of sending an over-limit request', () => {
  const result = buildContextWindow({
    messages: [{ role: 'user', content: 'a'.repeat(4_000) }],
    tokenBudget: 128,
  });

  assert.equal(result.messages.length, 1);
  assert.equal(result.truncatedLatestMessage, true);
  assert.ok(result.estimatedTokens <= 128);
  assert.match(result.messages[0].content, /content omitted/);
});

test('splits large summary sources into bounded chunks', () => {
  const chunks = createSummaryChunks([{ role: 'user', content: 'x'.repeat(4_000) }], 128);
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((chunk) => estimateMessagesTokens(chunk) <= 128));
});

test('compacts summary chunks cumulatively', async () => {
  const prompts = [];
  const result = await compactContext({
    messages: turns(2),
    contextSummary: 'Previous memory.',
    force: true,
    autoCompactTurns: 12,
    recentTurnsToKeep: 4,
    summaryChunkTokenBudget: 128,
    summarize: async (prompt) => {
      prompts.push(prompt);
      return `Summary ${prompts.length}`;
    },
  });

  assert.equal(result.compacted, true);
  assert.equal(result.coveredMessageCount, 4);
  assert.equal(result.contextSummary, `Summary ${prompts.length}`);
  assert.match(prompts[0], /Previous memory/);
});

test('does not call the summarizer before the selected threshold', async () => {
  const result = await compactContext({
    messages: turns(3),
    contextSummary: null,
    force: false,
    triggerMode: 'turns',
    autoCompactTurns: 4,
    recentTurnsToKeep: 1,
    summaryChunkTokenBudget: 128,
    summarize: async () => assert.fail('summarizer should not be called'),
  });

  assert.equal(result.compacted, false);
  assert.equal(result.coveredMessageCount, 0);
});

test('recognizes provider context-limit errors without retrying unrelated validation errors', () => {
  assert.equal(isContextLimitError(413, 'payload too large'), true);
  assert.equal(isContextLimitError(400, 'maximum context length exceeded'), true);
  assert.equal(isContextLimitError(400, 'unsupported model'), false);
});

test('shrinks the sliding window and retries a provider context-limit rejection', async () => {
  const sentTokenCounts = [];
  const responses = [
    new Response(JSON.stringify({ error: { message: 'maximum context length exceeded' } }), {
      status: 400,
    }),
    new Response('', { status: 200 }),
  ];
  const result = await requestWithContextLimitRetry({
    messages: turns(40).map((message) => ({ ...message, content: message.content.repeat(40) })),
    contextSummary: 'Earlier context',
    tokenBudget: 4_096,
    request: async (messages) => {
      sentTokenCounts.push(estimateMessagesTokens(messages));
      return responses.shift();
    },
    readFailure: async (response) => (await response.json()).error.message,
  });

  assert.equal(result.upstream.ok, true);
  assert.equal(result.attempts, 2);
  assert.equal(sentTokenCounts.length, 2);
  assert.ok(sentTokenCounts[1] < sentTokenCounts[0]);
  assert.ok(result.contextWindow.droppedMessageCount > 0);
});
