import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const DEFAULT_DATABASE_PATH = path.join(rootDir, 'openchat.sqlite');

const MAX_CONVERSATIONS = 10_000;
const MAX_MESSAGES_PER_CONVERSATION = 20_000;
const MAX_ID_LENGTH = 200;
const MAX_TITLE_LENGTH = 2_000;
const MAX_CONTENT_LENGTH = 2_000_000;

export class ConversationValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ConversationValidationError';
  }
}

function invalid(pathName, message) {
  throw new ConversationValidationError(`${pathName} ${message}`);
}

function normalizeRequiredString(value, pathName, maximumLength) {
  if (typeof value !== 'string' || !value.trim()) invalid(pathName, 'must be a non-empty string');
  if (value.length > maximumLength)
    invalid(pathName, `must not exceed ${maximumLength} characters`);
  return value;
}

function normalizeOptionalString(value, pathName, maximumLength) {
  if (value == null || value === '') return null;
  if (typeof value !== 'string') invalid(pathName, 'must be a string or null');
  if (value.length > maximumLength)
    invalid(pathName, `must not exceed ${maximumLength} characters`);
  return value;
}

function normalizeTimestamp(value, pathName, fallback) {
  if (value == null && fallback !== undefined) return fallback;
  if (!Number.isSafeInteger(value) || value < 0) invalid(pathName, 'must be a positive integer');
  return value;
}

function normalizeConversations(conversations) {
  if (!Array.isArray(conversations)) invalid('conversations', 'must be an array');
  if (conversations.length > MAX_CONVERSATIONS) {
    invalid('conversations', `must not contain more than ${MAX_CONVERSATIONS} items`);
  }

  const conversationIds = new Set();
  const messageIds = new Set();

  return conversations.map((conversation, conversationIndex) => {
    const basePath = `conversations[${conversationIndex}]`;
    if (!conversation || typeof conversation !== 'object') invalid(basePath, 'must be an object');

    const id = normalizeRequiredString(conversation.id, `${basePath}.id`, MAX_ID_LENGTH);
    if (conversationIds.has(id)) invalid(`${basePath}.id`, 'must be unique');
    conversationIds.add(id);

    const createdAt = normalizeTimestamp(
      conversation.createdAt,
      `${basePath}.createdAt`,
      Date.now(),
    );
    const updatedAt = normalizeTimestamp(
      conversation.updatedAt,
      `${basePath}.updatedAt`,
      createdAt,
    );
    const importedAt =
      conversation.importedAt == null
        ? null
        : normalizeTimestamp(conversation.importedAt, `${basePath}.importedAt`);

    if (!Array.isArray(conversation.messages)) invalid(`${basePath}.messages`, 'must be an array');
    if (conversation.messages.length > MAX_MESSAGES_PER_CONVERSATION) {
      invalid(
        `${basePath}.messages`,
        `must not contain more than ${MAX_MESSAGES_PER_CONVERSATION} items`,
      );
    }

    const messages = conversation.messages.map((message, messageIndex) => {
      const messagePath = `${basePath}.messages[${messageIndex}]`;
      if (!message || typeof message !== 'object') invalid(messagePath, 'must be an object');

      const messageId = normalizeRequiredString(message.id, `${messagePath}.id`, MAX_ID_LENGTH);
      if (messageIds.has(messageId)) invalid(`${messagePath}.id`, 'must be globally unique');
      messageIds.add(messageId);

      if (!['user', 'assistant'].includes(message.role)) {
        invalid(`${messagePath}.role`, 'must be user or assistant');
      }
      if (typeof message.content !== 'string')
        invalid(`${messagePath}.content`, 'must be a string');
      if (message.content.length > MAX_CONTENT_LENGTH) {
        invalid(`${messagePath}.content`, `must not exceed ${MAX_CONTENT_LENGTH} characters`);
      }

      return { id: messageId, role: message.role, content: message.content };
    });

    return {
      id,
      title: normalizeRequiredString(conversation.title, `${basePath}.title`, MAX_TITLE_LENGTH),
      createdAt,
      updatedAt,
      importedAt,
      sourceUrl: normalizeOptionalString(conversation.sourceUrl, `${basePath}.sourceUrl`, 10_000),
      model: normalizeRequiredString(conversation.model, `${basePath}.model`, 200),
      reasoningEffort: normalizeRequiredString(
        conversation.reasoningEffort,
        `${basePath}.reasoningEffort`,
        100,
      ),
      pinned: conversation.pinned === true,
      messages,
    };
  });
}

function initializeDatabase(database) {
  database.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;
  `);

  const version = database.prepare('PRAGMA user_version').get().user_version;
  if (version > 1) throw new Error(`Unsupported database schema version: ${version}`);

  database.exec(`
    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      position INTEGER NOT NULL,
      title TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      imported_at INTEGER,
      source_url TEXT,
      model TEXT NOT NULL,
      reasoning_effort TEXT NOT NULL,
      pinned INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1))
    ) STRICT;

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      position INTEGER NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
      content TEXT NOT NULL,
      UNIQUE (conversation_id, position)
    ) STRICT;

    CREATE INDEX IF NOT EXISTS messages_conversation_position
      ON messages (conversation_id, position);

    PRAGMA user_version = 1;
  `);
}

export function createConversationStore(databasePath = DEFAULT_DATABASE_PATH) {
  const database = new DatabaseSync(databasePath);

  try {
    initializeDatabase(database);
  } catch (error) {
    database.close();
    throw error;
  }

  const selectConversations = database.prepare(`
    SELECT id, title, created_at, updated_at, imported_at, source_url,
           model, reasoning_effort, pinned
    FROM conversations
    ORDER BY position
  `);
  const selectMessages = database.prepare(`
    SELECT id, role, content
    FROM messages
    WHERE conversation_id = ?
    ORDER BY position
  `);
  const insertConversation = database.prepare(`
    INSERT INTO conversations (
      id, position, title, created_at, updated_at, imported_at, source_url,
      model, reasoning_effort, pinned
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertMessage = database.prepare(`
    INSERT INTO messages (id, conversation_id, position, role, content)
    VALUES (?, ?, ?, ?, ?)
  `);

  return {
    listConversations() {
      return selectConversations.all().map((conversation) => ({
        id: conversation.id,
        title: conversation.title,
        createdAt: conversation.created_at,
        updatedAt: conversation.updated_at,
        ...(conversation.imported_at == null ? {} : { importedAt: conversation.imported_at }),
        ...(conversation.source_url == null ? {} : { sourceUrl: conversation.source_url }),
        model: conversation.model,
        reasoningEffort: conversation.reasoning_effort,
        pinned: conversation.pinned === 1,
        messages: selectMessages.all(conversation.id).map((message) => ({
          id: message.id,
          role: message.role,
          content: message.content,
        })),
      }));
    },

    replaceConversations(conversations) {
      const normalized = normalizeConversations(conversations);
      database.exec('BEGIN IMMEDIATE');

      try {
        database.exec('DELETE FROM conversations');
        normalized.forEach((conversation, conversationPosition) => {
          insertConversation.run(
            conversation.id,
            conversationPosition,
            conversation.title,
            conversation.createdAt,
            conversation.updatedAt,
            conversation.importedAt,
            conversation.sourceUrl,
            conversation.model,
            conversation.reasoningEffort,
            conversation.pinned ? 1 : 0,
          );
          conversation.messages.forEach((message, messagePosition) => {
            insertMessage.run(
              message.id,
              conversation.id,
              messagePosition,
              message.role,
              message.content,
            );
          });
        });
        database.exec('COMMIT');
      } catch (error) {
        database.exec('ROLLBACK');
        throw error;
      }

      return normalized.length;
    },

    close() {
      database.close();
    },
  };
}
