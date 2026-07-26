import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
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
  contextSummary: 'Ada asked the assistant to remember her name.',
  compactedMessageCount: 2,
  compactedAt: 1_710_000_003_000,
  messages: [
    { id: 'user-1', role: 'user', content: 'My name is Ada.' },
    {
      id: 'assistant-1',
      role: 'assistant',
      content: 'I will remember that in this chat.',
      variants: [
        { id: 'response-1', content: 'I can remember that.' },
        { id: 'response-2', content: 'I will remember that in this chat.' },
      ],
      activeVariantId: 'response-2',
    },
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

test('migrates legacy assistant messages into response variants', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'openchat-database-migration-'));
  const databasePath = path.join(directory, 'legacy.sqlite');
  const database = new DatabaseSync(databasePath);
  database.exec(`
    CREATE TABLE conversations (
      id TEXT PRIMARY KEY,
      position INTEGER NOT NULL,
      title TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      imported_at INTEGER,
      source_url TEXT,
      model TEXT NOT NULL,
      reasoning_effort TEXT NOT NULL,
      pinned INTEGER NOT NULL DEFAULT 0
    ) STRICT;
    CREATE TABLE messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      position INTEGER NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      UNIQUE (conversation_id, position)
    ) STRICT;
    INSERT INTO conversations VALUES (
      'chat-legacy', 0, 'Legacy', 100, 100, NULL, NULL, 'gpt-5.6-sol', 'medium', 0
    );
    INSERT INTO messages VALUES (
      'assistant-legacy', 'chat-legacy', 0, 'assistant', 'Legacy answer'
    );
    PRAGMA user_version = 1;
  `);
  database.close();

  const store = createConversationStore(databasePath);
  try {
    assert.deepEqual(store.listConversations()[0].messages[0], {
      id: 'assistant-legacy',
      role: 'assistant',
      content: 'Legacy answer',
      variants: [{ id: 'assistant-legacy', content: 'Legacy answer' }],
      activeVariantId: 'assistant-legacy',
    });
  } finally {
    store.close();
    await rm(directory, { recursive: true, force: true });
  }
});
