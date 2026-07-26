import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ChatGptImportError,
  decodeReactRouterStream,
  extractSharePayloadFromHtml,
  fetchSharedConversation,
  normalizeSharedConversation,
  parseChatGptShareUrl,
} from './chatgpt-import.js';

function flattenForRouter(value) {
  const values = [];
  const add = (item) => {
    const index = values.length;
    values.push(null);
    if (Array.isArray(item)) {
      values[index] = item.map(add);
    } else if (item && typeof item === 'object') {
      values[index] = Object.fromEntries(
        Object.entries(item).map(([key, child]) => [`_${add(key)}`, add(child)]),
      );
    } else {
      values[index] = item;
    }
    return index;
  };
  add(value);
  return values;
}

function createShareHtml(payload) {
  const routerData = {
    loaderData: {
      'routes/share.$shareId.($action)': {
        serverResponse: { type: 'data', data: payload },
      },
    },
  };
  const chunk = `${JSON.stringify(flattenForRouter(routerData))}\n`;
  return `<script>window.__reactRouterContext.streamController.enqueue(${JSON.stringify(chunk)});</script>`;
}

const sharedPayload = {
  title: '模块导入',
  create_time: 1710000000,
  linear_conversation: [
    {
      message: {
        author: { role: 'system' },
        content: { parts: ['hidden'] },
      },
    },
    {
      message: {
        author: { role: 'user' },
        content: { parts: ['默认导入和具名导入有什么区别？'] },
      },
    },
    {
      message: {
        author: { role: 'assistant' },
        content: { parts: ['默认导入对应 `export default`。'] },
      },
    },
  ],
};

test('accepts and canonicalizes only public ChatGPT share URLs', () => {
  assert.deepEqual(
    parseChatGptShareUrl(
      'https://chatgpt.com/share/6a6577a6-59bc-83e8-86fb-edd0aea7dc9b?locale=zh-CN',
    ),
    {
      shareId: '6a6577a6-59bc-83e8-86fb-edd0aea7dc9b',
      url: 'https://chatgpt.com/share/6a6577a6-59bc-83e8-86fb-edd0aea7dc9b',
    },
  );
  assert.throws(
    () => parseChatGptShareUrl('https://chatgpt.com.evil.test/share/12345678'),
    ChatGptImportError,
  );
  assert.throws(
    () => parseChatGptShareUrl('http://chatgpt.com/share/12345678'),
    ChatGptImportError,
  );
});

test('decodes the flattened React Router stream used by share pages', () => {
  const source = { loaderData: { route: { serverResponse: { type: 'data' } } } };
  assert.deepEqual(decodeReactRouterStream(JSON.stringify(flattenForRouter(source))), source);
});

test('extracts and normalizes the visible conversation from share page HTML', () => {
  const payload = extractSharePayloadFromHtml(createShareHtml(sharedPayload));
  assert.deepEqual(normalizeSharedConversation(payload, 'https://chatgpt.com/share/example123'), {
    title: '模块导入',
    sourceUrl: 'https://chatgpt.com/share/example123',
    createdAt: 1710000000000,
    messages: [
      { role: 'user', content: '默认导入和具名导入有什么区别？' },
      { role: 'assistant', content: '默认导入对应 `export default`。' },
    ],
  });
});

test('follows the current mapping branch when linear messages are unavailable', () => {
  const payload = {
    title: 'Branched chat',
    current_node: 'assistant-b',
    mapping: {
      root: { id: 'root', parent: null, message: null },
      user: {
        id: 'user',
        parent: 'root',
        message: { author: { role: 'user' }, content: { parts: ['Question'] } },
      },
      'assistant-a': {
        id: 'assistant-a',
        parent: 'user',
        message: { author: { role: 'assistant' }, content: { parts: ['Old branch'] } },
      },
      'assistant-b': {
        id: 'assistant-b',
        parent: 'user',
        message: { author: { role: 'assistant' }, content: { parts: ['Current branch'] } },
      },
    },
  };

  assert.deepEqual(
    normalizeSharedConversation(payload, 'https://chatgpt.com/share/example123').messages,
    [
      { role: 'user', content: 'Question' },
      { role: 'assistant', content: 'Current branch' },
    ],
  );
});

test('fetches the canonical public page and returns normalized data', async () => {
  let requestedUrl;
  const result = await fetchSharedConversation('https://chatgpt.com/share/example123?locale=en', {
    env: {},
    fetchImpl: async (url) => {
      requestedUrl = url;
      return new Response(createShareHtml(sharedPayload), {
        headers: { 'Content-Type': 'text/html' },
      });
    },
  });

  assert.equal(requestedUrl, 'https://chatgpt.com/share/example123');
  assert.equal(result.title, '模块导入');
  assert.equal(result.messages.length, 2);
});
