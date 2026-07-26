import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ChatGptImportError, fetchSharedConversation } from './chatgpt-import.js';
import {
  ConversationValidationError,
  DEFAULT_DATABASE_PATH,
  createConversationStore,
} from './database.js';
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

const app = express();
const port = Number(process.env.PORT) || 3001;
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const conversationStore = createConversationStore(
  process.env.OPENCHAT_DATABASE_PATH || DEFAULT_DATABASE_PATH,
);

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
  });
});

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

app.post('/api/chat', async (request, response) => {
  const { messages, model, reasoningEffort } = request.body ?? {};

  if (!Array.isArray(messages) || messages.length === 0) {
    return response.status(400).json({ error: 'messages must be a non-empty array' });
  }

  const validMessages = messages.filter(
    (message) =>
      ['user', 'assistant'].includes(message?.role) &&
      typeof message?.content === 'string' &&
      message.content.trim(),
  );

  if (validMessages.length === 0 || validMessages.at(-1).role !== 'user') {
    return response.status(400).json({ error: 'the latest message must be from the user' });
  }

  if (!isSupportedModel(model)) {
    return response.status(400).json({
      error: `请选择支持的模型：${SUPPORTED_MODELS.join('、')}`,
    });
  }

  if (!isSupportedReasoningEffort(model, reasoningEffort)) {
    return response.status(400).json({
      error: `模型 ${model} 不支持推理强度 ${reasoningEffort ?? '未指定'}。`,
    });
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

  let upstream;
  try {
    upstream = await fetch(createResponsesUrl(process.env.OPENAI_BASE_URL), {
      method: 'POST',
      headers: {
        Accept: 'text/event-stream',
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(createResponsesBody(validMessages, model, reasoningEffort)),
      signal: controller.signal,
    });
  } catch (error) {
    if (error.name === 'AbortError') return;
    console.error('Responses provider connection failed:', error.message);
    return response.status(502).json({ error: '无法连接到模型服务，请检查 Provider 地址。' });
  }

  if (!upstream.ok) {
    const payload = await upstream.json().catch(() => null);
    const message = payload?.error?.message || payload?.error || `HTTP ${upstream.status}`;
    console.error('Responses provider rejected the request:', message);
    return response.status(upstream.status >= 500 ? 502 : upstream.status).json({
      error: `模型服务请求失败：${message}`,
    });
  }

  response.status(200);
  response.set({
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Content-Type-Options': 'nosniff',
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
