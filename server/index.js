import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ChatGptImportError, fetchSharedConversation } from './chatgpt-import.js';
import {
  DEFAULT_AUTO_COMPACT_TOKEN_THRESHOLD,
  DEFAULT_AUTO_COMPACT_TURNS,
  DEFAULT_CONTEXT_TOKEN_BUDGET,
  DEFAULT_RECENT_TURNS_TO_KEEP,
  DEFAULT_SUMMARY_CHUNK_TOKEN_BUDGET,
  compactContext,
  readPositiveInteger,
  requestWithContextLimitRetry,
} from './context.js';
import {
  ConversationValidationError,
  DEFAULT_DATABASE_PATH,
  createConversationStore,
} from './database.js';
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
import { requestResponses } from './responses-client.js';

const app = express();
const port = Number(process.env.PORT) || 3001;
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const conversationStore = createConversationStore(
  process.env.OPENCHAT_DATABASE_PATH || DEFAULT_DATABASE_PATH,
);
const contextConfig = Object.freeze({
  tokenBudget: readPositiveInteger(
    process.env.OPENCHAT_CONTEXT_TOKEN_BUDGET,
    DEFAULT_CONTEXT_TOKEN_BUDGET,
    1_024,
  ),
  recentTurnsToKeep: readPositiveInteger(
    process.env.OPENCHAT_RECENT_TURNS_TO_KEEP,
    DEFAULT_RECENT_TURNS_TO_KEEP,
  ),
  summaryChunkTokenBudget: readPositiveInteger(
    process.env.OPENCHAT_SUMMARY_CHUNK_TOKEN_BUDGET,
    DEFAULT_SUMMARY_CHUNK_TOKEN_BUDGET,
    1_024,
  ),
});

app.disable('x-powered-by');
app.use(express.json({ limit: '10mb' }));

app.get('/api/health', (_request, response) => {
  response.json({
    ok: true,
    service: 'chatgpt-web-api',
    provider: 'OpenAI',
    wireApi: 'responses',
    configured: Boolean(process.env.OPENAI_API_KEY),
    storage: 'sqlite',
    models: SUPPORTED_MODELS,
    reasoningEfforts: REASONING_EFFORTS,
    context: {
      tokenBudget: contextConfig.tokenBudget,
      defaultAutoCompactTurns: DEFAULT_AUTO_COMPACT_TURNS,
      defaultAutoCompactTokenThreshold: DEFAULT_AUTO_COMPACT_TOKEN_THRESHOLD,
      recentTurnsToKeep: contextConfig.recentTurnsToKeep,
    },
  });
});

function validChatMessages(messages) {
  return Array.isArray(messages)
    ? messages.filter(
        (message) =>
          ['user', 'assistant'].includes(message?.role) &&
          typeof message?.content === 'string' &&
          message.content.trim(),
      )
    : [];
}

function validateModelSelection(model, reasoningEffort, response) {
  if (!isSupportedModel(model)) {
    response.status(400).json({ error: `请选择支持的模型：${SUPPORTED_MODELS.join('、')}` });
    return false;
  }

  if (!isSupportedReasoningEffort(model, reasoningEffort)) {
    response.status(400).json({
      error: `模型 ${model} 不支持推理强度 ${reasoningEffort ?? '未指定'}。`,
    });
    return false;
  }
  return true;
}

function validContextSummary(summary) {
  return summary == null || (typeof summary === 'string' && summary.length <= 200_000);
}

function readCompactSettings(body) {
  const triggerMode = body?.triggerMode === 'tokens' ? 'tokens' : 'turns';
  const turnThreshold = Number(body?.turnThreshold ?? DEFAULT_AUTO_COMPACT_TURNS);
  const tokenThreshold = Number(body?.tokenThreshold ?? DEFAULT_AUTO_COMPACT_TOKEN_THRESHOLD);

  if (!Number.isSafeInteger(turnThreshold) || turnThreshold < 2 || turnThreshold > 100) {
    throw new TypeError('轮次阈值必须是 2 到 100 之间的整数。');
  }
  if (!Number.isSafeInteger(tokenThreshold) || tokenThreshold < 1_000 || tokenThreshold > 200_000) {
    throw new TypeError('Token 阈值必须是 1000 到 200000 之间的整数。');
  }
  return { triggerMode, turnThreshold, tokenThreshold };
}

async function readProviderFailure(upstream) {
  const raw = await upstream.text().catch(() => '');
  try {
    const payload = JSON.parse(raw);
    return payload?.error?.message || payload?.error || raw || `HTTP ${upstream.status}`;
  } catch {
    return raw || `HTTP ${upstream.status}`;
  }
}

async function collectProviderText(upstream) {
  const contentType = upstream.headers.get('content-type') ?? '';
  if (!contentType.includes('text/event-stream')) {
    const payload = await upstream.json();
    return extractResponseText(payload);
  }

  const reader = upstream.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let content = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parsed = splitSseEvents(buffer);
    buffer = parsed.remainder;

    for (const block of parsed.events) {
      const event = parseSseEvent(block);
      if (!event) continue;
      if (event.type === 'error') throw new Error(event.message || '模型流式响应失败');
      content += extractTextDelta(event);
      if (!content && event.type === 'response.completed') {
        content = extractResponseText(event.response);
      }
    }
  }

  return content;
}

app.get('/api/conversations', (_request, response) => {
  response.json({ conversations: conversationStore.listConversations() });
});

app.put('/api/conversations', (request, response) => {
  try {
    const count = conversationStore.replaceConversations(request.body?.conversations);
    response.json({ ok: true, count });
  } catch (error) {
    if (error instanceof ConversationValidationError) {
      return response.status(400).json({ error: error.message });
    }

    console.error('Conversation persistence failed:', error);
    return response.status(500).json({ error: '保存对话时发生未知错误。' });
  }
});

app.post('/api/import/chatgpt', async (request, response) => {
  try {
    const conversation = await fetchSharedConversation(request.body?.url);
    response.json(conversation);
  } catch (error) {
    if (error instanceof ChatGptImportError) {
      return response.status(error.status).json({ error: error.message, code: error.code });
    }

    console.error('ChatGPT share import failed:', error);
    return response.status(500).json({ error: '导入会话时发生未知错误。' });
  }
});

app.post('/api/context/compact', async (request, response) => {
  const { messages, model, reasoningEffort, contextSummary, force = false } = request.body ?? {};
  const validMessages = validChatMessages(messages);

  if (!Array.isArray(messages) || validMessages.length !== messages.length) {
    return response
      .status(400)
      .json({ error: 'messages must contain valid conversation messages' });
  }
  if (!validContextSummary(contextSummary)) {
    return response.status(400).json({ error: 'contextSummary is too large or invalid' });
  }
  if (!validateModelSelection(model, reasoningEffort, response)) return undefined;

  let compactSettings;
  try {
    compactSettings = readCompactSettings(request.body);
  } catch (error) {
    return response.status(400).json({ error: error.message });
  }

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return response.status(503).json({
      error: '服务尚未配置 API Key，请在 .env 中设置 OPENAI_API_KEY。',
    });
  }

  const controller = new AbortController();
  request.on('aborted', () => controller.abort());
  response.on('close', () => {
    if (!response.writableEnded) controller.abort();
  });

  try {
    const result = await compactContext({
      messages: validMessages,
      contextSummary,
      force: force === true,
      triggerMode: compactSettings.triggerMode,
      autoCompactTurns: compactSettings.turnThreshold,
      autoCompactTokenThreshold: compactSettings.tokenThreshold,
      recentTurnsToKeep: contextConfig.recentTurnsToKeep,
      summaryChunkTokenBudget: contextConfig.summaryChunkTokenBudget,
      summarize: async (prompt) => {
        const upstream = await requestResponses({
          apiKey,
          baseUrl: process.env.OPENAI_BASE_URL,
          messages: [{ role: 'user', content: prompt }],
          model,
          reasoningEffort: 'low',
          signal: controller.signal,
        });
        if (!upstream.ok) {
          const message = await readProviderFailure(upstream);
          throw new Error(`模型服务无法生成摘要：${message}`);
        }
        return collectProviderText(upstream);
      },
    });

    return response.json({ ...result, compactedAt: result.compacted ? Date.now() : null });
  } catch (error) {
    if (error.name === 'AbortError') return undefined;
    console.error('Context compaction failed:', error.message);
    return response.status(502).json({ error: error.message || '上下文压缩失败，请稍后重试。' });
  }
});

app.post('/api/chat', async (request, response) => {
  const { messages, model, reasoningEffort, contextSummary } = request.body ?? {};

  if (!Array.isArray(messages) || messages.length === 0) {
    return response.status(400).json({ error: 'messages must be a non-empty array' });
  }

  const validMessages = validChatMessages(messages);

  if (validMessages.length === 0 || validMessages.at(-1).role !== 'user') {
    return response.status(400).json({ error: 'the latest message must be from the user' });
  }

  if (!validContextSummary(contextSummary)) {
    return response.status(400).json({ error: 'contextSummary is too large or invalid' });
  }
  if (!validateModelSelection(model, reasoningEffort, response)) return undefined;

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return response.status(503).json({
      error: '服务尚未配置 API Key，请在 .env 中设置 OPENAI_API_KEY。',
    });
  }

  const controller = new AbortController();
  request.on('aborted', () => controller.abort());
  response.on('close', () => {
    if (!response.writableEnded) controller.abort();
  });

  let providerResult;
  try {
    providerResult = await requestWithContextLimitRetry({
      messages: validMessages,
      contextSummary,
      tokenBudget: contextConfig.tokenBudget,
      readFailure: readProviderFailure,
      request: (contextMessages) =>
        requestResponses({
          apiKey,
          baseUrl: process.env.OPENAI_BASE_URL,
          messages: contextMessages,
          model,
          reasoningEffort,
          signal: controller.signal,
        }),
    });
  } catch (error) {
    if (error.name === 'AbortError') return undefined;
    console.error('Responses provider connection failed:', error.message);
    return response.status(502).json({ error: '无法连接到模型服务，请检查 Provider 地址。' });
  }

  const { upstream, contextWindow, providerFailure } = providerResult;
  if (!upstream.ok) {
    console.error('Responses provider rejected the request:', providerFailure);
    return response.status(upstream.status >= 500 ? 502 : upstream.status).json({
      error: `模型服务请求失败：${providerFailure}`,
    });
  }

  response.status(200);
  response.set({
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Content-Type-Options': 'nosniff',
    'X-OpenChat-Context-Dropped-Messages': String(contextWindow.droppedMessageCount),
    'X-OpenChat-Context-Estimated-Tokens': String(contextWindow.estimatedTokens),
    'X-OpenChat-Context-Truncated': String(contextWindow.truncatedLatestMessage),
  });
  response.flushHeaders();

  const contentType = upstream.headers.get('content-type') ?? '';

  try {
    if (!contentType.includes('text/event-stream')) {
      const payload = await upstream.json();
      response.end(extractResponseText(payload) || '模型未返回文本内容。');
      return;
    }

    const reader = upstream.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let wroteText = false;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parsed = splitSseEvents(buffer);
      buffer = parsed.remainder;

      for (const block of parsed.events) {
        const event = parseSseEvent(block);
        if (!event) continue;
        if (event.type === 'error') throw new Error(event.message || '模型流式响应失败');

        const delta = extractTextDelta(event);
        if (delta) {
          wroteText = true;
          response.write(delta);
        }

        if (!wroteText && event.type === 'response.completed') {
          const completedText = extractResponseText(event.response);
          if (completedText) {
            wroteText = true;
            response.write(completedText);
          }
        }
      }
    }

    if (!wroteText) response.write('模型未返回文本内容。');
    response.end();
  } catch (error) {
    if (error.name !== 'AbortError') {
      console.error('Responses stream failed:', error.message);
      if (!response.writableEnded) response.end('\n\n模型响应意外中断，请稍后重试。');
    }
  }
});

if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.join(rootDir, 'dist')));
  app.get('*splat', (_request, response) => {
    response.sendFile(path.join(rootDir, 'dist', 'index.html'));
  });
}

let conversationStoreOpen = true;
const closeConversationStore = () => {
  if (!conversationStoreOpen) return;
  conversationStoreOpen = false;
  conversationStore.close();
};

const server = app.listen(port, (error) => {
  if (error) {
    console.error(`ChatGPT Web API failed to listen on port ${port}:`, error.message);
    closeConversationStore();
    process.exitCode = 1;
    return;
  }

  console.log(`ChatGPT Web API listening on http://localhost:${port}`);
});
server.ref();
server.on('close', closeConversationStore);

export { app, conversationStore, server };
