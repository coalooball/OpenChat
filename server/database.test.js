import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  ConversationValidationError,
  DEFAULT_DATABASE_PATH,
  createConversationStore,
} from './database.js';

async function withTemporaryStore(run) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'openchat-database-'));
  const store = createConversationStore(path.join(directory, 'test.sqlite'));

  try {
    await run(store);
  } finally {
    store.close();
    await rm(directory, { recursive: true, force: true });
  }
}

const conversation = {
  id: 'chat-1',
  title: 'Persistent context',
  createdAt: 1_710_000_000_000,
  updatedAt: 1_710_000_001_000,
  importedAt: 1_710_000_002_000,
  sourceUrl: 'https://chatgpt.com/share/example',
  model: 'gpt-5.6-sol',
  reasoningEffort: 'high',
  pinned: true,
  messages: [
    { id: 'user-1', role: 'user', content: 'My name is Ada.' },
    { id: 'assistant-1', role: 'assistant', content: 'I will remember that in this chat.' },
    { id: 'user-2', role: 'user', content: 'What is my name?' },
  ],
};

test('the default database lives in the project root', () => {
  assert.equal(DEFAULT_DATABASE_PATH, path.resolve('openchat.sqlite'));
});

test('conversation snapshots round-trip with ordered context and metadata', async () => {
  await withTemporaryStore((store) => {
    assert.equal(store.replaceConversations([conversation]), 1);
    assert.deepEqual(store.listConversations(), [conversation]);
  });
});

test('replacing a snapshot removes deleted conversations', async () => {
  await withTemporaryStore((store) => {
    store.replaceConversations([conversation]);
    store.replaceConversations([]);
    assert.deepEqual(store.listConversations(), []);
  });
});

test('invalid snapshots do not alter the existing database', async () => {
  await withTemporaryStore((store) => {
    store.replaceConversations([conversation]);

    assert.throws(
      () =>
        store.replaceConversations([
          conversation,
          { ...conversation, title: 'Duplicate conversation' },
        ]),
      ConversationValidationError,
    );
    assert.deepEqual(store.listConversations(), [conversation]);
  });
});
