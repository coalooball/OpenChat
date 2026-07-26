import { ProxyAgent } from 'undici';

const SHARE_ROUTE_ID = 'routes/share.$shareId.($action)';
const SHARE_ID_PATTERN = /^[A-Za-z0-9_-]{8,128}$/;
const MAX_SHARE_PAGE_BYTES = 4 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 15_000;

export class ChatGptImportError extends Error {
  constructor(message, { code = 'IMPORT_FAILED', status = 502 } = {}) {
    super(message);
    this.name = 'ChatGptImportError';
    this.code = code;
    this.status = status;
  }
}

export function parseChatGptShareUrl(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 2048) {
    throw new ChatGptImportError('请输入有效的 ChatGPT 分享链接。', {
      code: 'INVALID_URL',
      status: 400,
    });
  }

  let url;
  try {
    url = new URL(value.trim());
  } catch {
    throw new ChatGptImportError('请输入有效的 ChatGPT 分享链接。', {
      code: 'INVALID_URL',
      status: 400,
    });
  }

  const pathMatch = url.pathname.match(/^\/share\/([^/]+)(?:\/continue)?\/?$/);
  const shareId = pathMatch?.[1];
  if (
    url.protocol !== 'https:' ||
    url.hostname !== 'chatgpt.com' ||
    url.port ||
    url.username ||
    url.password ||
    !shareId ||
    !SHARE_ID_PATTERN.test(shareId)
  ) {
    throw new ChatGptImportError('仅支持公开的 chatgpt.com/share 分享链接。', {
      code: 'INVALID_URL',
      status: 400,
    });
  }

  return {
    shareId,
    url: `https://chatgpt.com/share/${shareId}`,
  };
}

export function decodeReactRouterStream(serialized) {
  const values = JSON.parse(serialized);
  if (!Array.isArray(values)) {
    throw new TypeError('The React Router stream payload must be an array.');
  }

  const decoded = new Map();

  const decodeIndex = (index) => {
    if (!Number.isInteger(index) || index < 0 || index >= values.length) return undefined;
    if (decoded.has(index)) return decoded.get(index);

    const value = values[index];
    if (value === null || typeof value !== 'object') return value;

    if (Array.isArray(value)) {
      if (typeof value[0] === 'string') return undefined;
      const result = [];
      decoded.set(index, result);
      for (const item of value) {
        result.push(typeof item === 'number' ? decodeIndex(item) : item);
      }
      return result;
    }

    const result = {};
    decoded.set(index, result);
    for (const [encodedKey, encodedValue] of Object.entries(value)) {
      const keyMatch = encodedKey.match(/^_(\d+)$/);
      const key = keyMatch ? decodeIndex(Number(keyMatch[1])) : encodedKey;
      if (typeof key !== 'string') continue;
      const nextValue = typeof encodedValue === 'number' ? decodeIndex(encodedValue) : encodedValue;
      if (nextValue !== undefined) result[key] = nextValue;
    }
    return result;
  };

  return decodeIndex(0);
}

function findServerResponse(root) {
  const direct = root?.loaderData?.[SHARE_ROUTE_ID]?.serverResponse;
  if (direct && typeof direct === 'object') return direct;

  const queue = [root];
  const visited = new Set();
  while (queue.length > 0 && visited.size < 2000) {
    const value = queue.shift();
    if (!value || typeof value !== 'object' || visited.has(value)) continue;
    visited.add(value);
    if (value.serverResponse && typeof value.serverResponse === 'object') {
      return value.serverResponse;
    }
    queue.push(...(Array.isArray(value) ? value : Object.values(value)));
  }

  return null;
}

export function extractSharePayloadFromHtml(html) {
  if (typeof html !== 'string') throw new TypeError('Share page HTML must be a string.');

  const streamPattern = /streamController\.enqueue\(("(?:\\[\s\S]|[^"\\])*")\)/g;
  for (const match of html.matchAll(streamPattern)) {
    let chunk;
    try {
      chunk = JSON.parse(match[1]);
    } catch {
      continue;
    }

    for (const line of chunk.split('\n')) {
      if (!line.trimStart().startsWith('[')) continue;
      try {
        const serverResponse = findServerResponse(decodeReactRouterStream(line));
        if (!serverResponse) continue;
        if (serverResponse.type === 'data' && serverResponse.data) return serverResponse.data;
        if (serverResponse.data?.mapping) return serverResponse.data;
        if (serverResponse.type === 'error') {
          throw new ChatGptImportError('这个分享链接已失效或无法访问。', {
            code: 'NOT_FOUND',
            status: 404,
          });
        }
      } catch (error) {
        if (error instanceof ChatGptImportError) throw error;
      }
    }
  }

  throw new ChatGptImportError('无法读取这个 ChatGPT 分享页面。', {
    code: 'INVALID_RESPONSE',
    status: 502,
  });
}

function extractPartText(part) {
  if (typeof part === 'string') return part;
  if (!part || typeof part !== 'object') return '';
  if (typeof part.text === 'string') return part.text;
  if (typeof part.transcript === 'string') return part.transcript;
  if (part.content_type === 'image_asset_pointer') return '[图片]';
  return '';
}

function normalizeMessage(candidate) {
  const message = candidate?.message ?? candidate;
  const role = message?.author?.role;
  if (!['user', 'assistant'].includes(role)) return null;
  if (message.metadata?.is_visually_hidden_from_conversation) return null;

  const parts = Array.isArray(message.content?.parts) ? message.content.parts : [];
  const content = (
    parts.length > 0 ? parts.map(extractPartText).join('\n') : message.content?.text
  )?.trim();
  if (!content) return null;
  return { role, content };
}

function getMessageCandidates(payload) {
  if (Array.isArray(payload.linear_conversation)) return payload.linear_conversation;

  const mapping = payload.mapping;
  if (!mapping || typeof mapping !== 'object') return [];

  if (typeof payload.current_node === 'string') {
    const branch = [];
    const visited = new Set();
    let nodeId = payload.current_node;
    while (nodeId && !visited.has(nodeId)) {
      visited.add(nodeId);
      const node = mapping[nodeId];
      if (!node) break;
      branch.push(node);
      nodeId = node.parent;
    }
    return branch.reverse();
  }

  return Object.values(mapping).sort(
    (left, right) => (left?.message?.create_time ?? 0) - (right?.message?.create_time ?? 0),
  );
}

export function normalizeSharedConversation(payload, sourceUrl) {
  if (!payload || typeof payload !== 'object') {
    throw new ChatGptImportError('分享页面没有包含可导入的会话。', {
      code: 'INVALID_RESPONSE',
      status: 502,
    });
  }

  const messages = getMessageCandidates(payload).map(normalizeMessage).filter(Boolean);
  if (messages.length === 0) {
    throw new ChatGptImportError('分享页面没有包含可导入的文字消息。', {
      code: 'EMPTY_CONVERSATION',
      status: 422,
    });
  }

  const fallbackTitle =
    messages.find((message) => message.role === 'user')?.content ?? '导入的对话';
  const title = (typeof payload.title === 'string' ? payload.title : fallbackTitle)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);

  return {
    title: title || '导入的对话',
    messages,
    sourceUrl,
    createdAt: Number.isFinite(payload.create_time) ? Math.round(payload.create_time * 1000) : null,
  };
}

async function readLimitedText(response) {
  const contentLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(contentLength) && contentLength > MAX_SHARE_PAGE_BYTES) {
    throw new ChatGptImportError('这个分享页面过大，无法导入。', {
      code: 'RESPONSE_TOO_LARGE',
      status: 413,
    });
  }

  if (!response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_SHARE_PAGE_BYTES) {
      await reader.cancel();
      throw new ChatGptImportError('这个分享页面过大，无法导入。', {
        code: 'RESPONSE_TOO_LARGE',
        status: 413,
      });
    }
    text += decoder.decode(value, { stream: true });
  }

  return text + decoder.decode();
}

function getHttpProxyUrl(env) {
  const value = env.https_proxy || env.HTTPS_PROXY || env.http_proxy || env.HTTP_PROXY;
  if (!value) return null;
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) ? url.toString() : null;
  } catch {
    return null;
  }
}

export async function fetchSharedConversation(
  value,
  { fetchImpl = globalThis.fetch, env = process.env } = {},
) {
  const share = parseChatGptShareUrl(value);
  const proxyUrl = getHttpProxyUrl(env);
  const dispatcher = proxyUrl ? new ProxyAgent(proxyUrl) : null;

  try {
    const response = await fetchImpl(share.url, {
      headers: {
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.7',
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/136 Safari/537.36',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      ...(dispatcher ? { dispatcher } : {}),
    });

    if (!response.ok) {
      throw new ChatGptImportError(
        response.status === 404
          ? '这个分享链接已失效或无法访问。'
          : 'ChatGPT 分享页面暂时无法访问。',
        {
          code: response.status === 404 ? 'NOT_FOUND' : 'UPSTREAM_ERROR',
          status: response.status === 404 ? 404 : 502,
        },
      );
    }

    const html = await readLimitedText(response);
    return normalizeSharedConversation(extractSharePayloadFromHtml(html), share.url);
  } catch (error) {
    if (error instanceof ChatGptImportError) throw error;
    if (error?.name === 'TimeoutError') {
      throw new ChatGptImportError('读取 ChatGPT 分享页面超时，请稍后重试。', {
        code: 'TIMEOUT',
        status: 504,
      });
    }
    throw new ChatGptImportError('无法连接到 ChatGPT 分享页面。', {
      code: 'UPSTREAM_ERROR',
      status: 502,
    });
  } finally {
    try {
      await dispatcher?.destroy();
    } catch {
      // The request result is authoritative even if proxy cleanup fails.
    }
  }
}
