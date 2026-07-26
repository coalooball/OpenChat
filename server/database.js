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
const MAX_VARIANTS_PER_MESSAGE = 100;
const MAX_CONTEXT_SUMMARY_LENGTH = 200_000;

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
  const variantIds = new Set();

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
      if (message.role === 'user') {
        if (message.content.length > MAX_CONTENT_LENGTH) {
          invalid(`${messagePath}.content`, `must not exceed ${MAX_CONTENT_LENGTH} characters`);
        }
        return { id: messageId, role: message.role, content: message.content };
      }

      const variants = Array.isArray(message.variants)
        ? message.variants
        : [{ id: messageId, content: message.content }];
      if (variants.length === 0) invalid(`${messagePath}.variants`, 'must not be empty');
      if (variants.length > MAX_VARIANTS_PER_MESSAGE) {
        invalid(
          `${messagePath}.variants`,
          `must not contain more than ${MAX_VARIANTS_PER_MESSAGE} items`,
        );
      }
      const normalizedVariants = variants.map((variant, variantIndex) => {
        const variantPath = `${messagePath}.variants[${variantIndex}]`;
        if (!variant || typeof variant !== 'object') invalid(variantPath, 'must be an object');
        const variantId = normalizeRequiredString(variant.id, `${variantPath}.id`, MAX_ID_LENGTH);
        if (variantIds.has(variantId)) invalid(`${variantPath}.id`, 'must be globally unique');
        variantIds.add(variantId);
        if (typeof variant.content !== 'string')
          invalid(`${variantPath}.content`, 'must be a string');
        if (variant.content.length > MAX_CONTENT_LENGTH) {
          invalid(`${variantPath}.content`, `must not exceed ${MAX_CONTENT_LENGTH} characters`);
        }
        return { id: variantId, content: variant.content };
      });
      const activeVariant =
        normalizedVariants.find((variant) => variant.id === message.activeVariantId) ??
        normalizedVariants.at(-1);

      return {
        id: messageId,
        role: message.role,
        content: activeVariant.content,
        variants: normalizedVariants,
        activeVariantId: activeVariant.id,
      };
    });

    const contextSummary = normalizeOptionalString(
      conversation.contextSummary,
      `${basePath}.contextSummary`,
      MAX_CONTEXT_SUMMARY_LENGTH,
    );
    let compactedMessageCount = 0;
    let compactedAt = null;
    if (contextSummary) {
      compactedMessageCount = conversation.compactedMessageCount ?? 0;
      if (
        !Number.isSafeInteger(compactedMessageCount) ||
        compactedMessageCount < 0 ||
        compactedMessageCount > messages.length
      ) {
        invalid(
          `${basePath}.compactedMessageCount`,
          `must be an integer between 0 and ${messages.length}`,
        );
      }
      compactedAt =
        conversation.compactedAt == null
          ? updatedAt
          : normalizeTimestamp(conversation.compactedAt, `${basePath}.compactedAt`);
    }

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
      contextSummary,
      compactedMessageCount,
      compactedAt,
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
  if (version > 3) throw new Error(`Unsupported database schema version: ${version}`);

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
      pinned INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1)),
      context_summary TEXT,
      compacted_message_count INTEGER NOT NULL DEFAULT 0,
      compacted_at INTEGER
    ) STRICT;

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      position INTEGER NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
      content TEXT NOT NULL,
      variants_json TEXT,
      active_variant_id TEXT,
      UNIQUE (conversation_id, position)
    ) STRICT;

    CREATE INDEX IF NOT EXISTS messages_conversation_position
      ON messages (conversation_id, position);
  `);

  if (version === 1) {
    database.exec(`
      BEGIN;
      ALTER TABLE messages ADD COLUMN variants_json TEXT;
      ALTER TABLE messages ADD COLUMN active_variant_id TEXT;
      ALTER TABLE conversations ADD COLUMN context_summary TEXT;
      ALTER TABLE conversations ADD COLUMN compacted_message_count INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE conversations ADD COLUMN compacted_at INTEGER;
      PRAGMA user_version = 3;
      COMMIT;
    `);
  } else if (version === 2) {
    database.exec(`
      BEGIN;
      ALTER TABLE conversations ADD COLUMN context_summary TEXT;
      ALTER TABLE conversations ADD COLUMN compacted_message_count INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE conversations ADD COLUMN compacted_at INTEGER;
      PRAGMA user_version = 3;
      COMMIT;
    `);
  } else {
    database.exec('PRAGMA user_version = 3;');
  }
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
           model, reasoning_effort, pinned, context_summary, compacted_message_count, compacted_at
    FROM conversations
    ORDER BY position
  `);
  const selectMessages = database.prepare(`
    SELECT id, role, content, variants_json, active_variant_id
    FROM messages
    WHERE conversation_id = ?
    ORDER BY position
  `);
  const insertConversation = database.prepare(`
    INSERT INTO conversations (
      id, position, title, created_at, updated_at, imported_at, source_url,
      model, reasoning_effort, pinned, context_summary, compacted_message_count, compacted_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertMessage = database.prepare(`
    INSERT INTO messages (
      id, conversation_id, position, role, content, variants_json, active_variant_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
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
        ...(conversation.context_summary == null
          ? {}
          : {
              contextSummary: conversation.context_summary,
              compactedMessageCount: conversation.compacted_message_count,
              compactedAt: conversation.compacted_at,
            }),
        messages: selectMessages.all(conversation.id).map((message) => {
          if (message.role === 'user') {
            return { id: message.id, role: message.role, content: message.content };
          }

          const variants = message.variants_json
            ? JSON.parse(message.variants_json)
            : [{ id: message.id, content: message.content }];
          const activeVariant =
            variants.find((variant) => variant.id === message.active_variant_id) ?? variants.at(-1);
          return {
            id: message.id,
            role: message.role,
            content: activeVariant.content,
            variants,
            activeVariantId: activeVariant.id,
          };
        }),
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
            conversation.contextSummary,
            conversation.compactedMessageCount,
            conversation.compactedAt,
          );
          conversation.messages.forEach((message, messagePosition) => {
            insertMessage.run(
              message.id,
              conversation.id,
              messagePosition,
              message.role,
              message.content,
              message.role === 'assistant' ? JSON.stringify(message.variants) : null,
              message.role === 'assistant' ? message.activeVariantId : null,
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
