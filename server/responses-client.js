import { randomUUID } from 'node:crypto';

const DEFAULT_BASE_URL = 'https://code.nextcloud.games';
export const CODEX_REQUEST_TEMPLATE = {
  phase: 'request',
  url: 'https://code.nextcloud.games/responses',
  headers: {
    'x-codex-beta-features': 'remote_compaction_v2',
    'x-codex-turn-metadata': '{"sandbox":"seatbelt"}',
    'x-openai-internal-codex-responses-lite': 'true',
    accept: 'text/event-stream',
    'content-type': 'application/json',
    authorization: '[REDACTED]',
    originator: 'codex_exec',
    'user-agent': 'codex_exec/0.145.0',
  },
  body: {
    model: 'gpt-5.6-sol',
    input: [
      {
        type: 'message',
        role: 'user',
        content: [{ type: 'input_text', text: '' }],
      },
    ],
    tool_choice: 'auto',
    parallel_tool_calls: false,
    reasoning: { effort: 'xhigh', context: 'all_turns' },
    store: false,
    stream: true,
    include: ['reasoning.encrypted_content'],
    prompt_cache_key: '',
    text: { verbosity: 'low' },
    client_metadata: {},
  },
};

const FORWARDED_HEADERS = new Set([
  'accept',
  'content-type',
  'originator',
  'user-agent',
  'x-codex-beta-features',
  'x-openai-internal-codex-responses-lite',
]);

export function authorizationValue(apiKey) {
  const value = apiKey.trim();
  return value.toLowerCase().startsWith('bearer ') ? value : `Bearer ${value}`;
}

function createTurnMetadata(capturedHeaders, createId, now) {
  const sessionId = createId();
  const turnId = createId();
  const installationId = createId();
  const windowId = `${sessionId}:0`;

  let metadata = {};
  const rawMetadata = capturedHeaders['x-codex-turn-metadata'];
  if (rawMetadata) {
    try {
      metadata = JSON.parse(rawMetadata);
    } catch {
      metadata = {};
    }
  }

  Object.assign(metadata, {
    installation_id: installationId,
    session_id: sessionId,
    thread_id: sessionId,
    turn_id: turnId,
    window_id: windowId,
    request_kind: 'turn',
    thread_source: 'user',
    turn_started_at_unix_ms: now(),
  });

  return {
    metadata,
    ids: { sessionId, threadId: sessionId, turnId, installationId, windowId },
  };
}

function toCapturedHeaders(headers = {}) {
  return Object.fromEntries(
    Object.entries(headers).map(([key, value]) => [String(key).toLowerCase(), String(value)]),
  );
}

function toResponsesInput(messages) {
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new TypeError('messages must be a non-empty array');
  }

  return messages.map((message) => {
    if (
      !['user', 'assistant'].includes(message?.role) ||
      typeof message.content !== 'string' ||
      !message.content.trim()
    ) {
      throw new TypeError('messages must contain non-empty user or assistant content');
    }

    return {
      type: 'message',
      role: message.role,
      content: [
        {
          type: message.role === 'assistant' ? 'output_text' : 'input_text',
          text: message.content,
        },
      ],
    };
  });
}

function replaceCapturedConversation(body, messages) {
  if (!Array.isArray(body.input)) {
    throw new TypeError('request template body must contain an input array');
  }

  const promptIndex = body.input.findLastIndex(
    (item) =>
      item?.type === 'message' &&
      item.role === 'user' &&
      item.content?.some((content) => content?.type === 'input_text' && 'text' in content),
  );
  if (promptIndex === -1) {
    throw new TypeError('request template has no user input_text item to replace');
  }

  body.input.splice(promptIndex, 1, ...toResponsesInput(messages));
}

function createRequestUrl(baseUrl, capturedUrl) {
  const parsedCaptureUrl = new URL(capturedUrl);
  const endpoint = `${parsedCaptureUrl.pathname || '/responses'}${parsedCaptureUrl.search}`;
  return `${baseUrl.replace(/\/+$/, '')}/${endpoint.replace(/^\/+/, '')}`;
}

export function buildResponsesRequest({
  apiKey,
  baseUrl = DEFAULT_BASE_URL,
  messages,
  model,
  reasoningEffort,
  requestTemplate = CODEX_REQUEST_TEMPLATE,
  signal,
  createId = randomUUID,
  now = Date.now,
}) {
  if (
    requestTemplate?.phase !== 'request' ||
    !requestTemplate.body ||
    typeof requestTemplate.body !== 'object' ||
    Array.isArray(requestTemplate.body)
  ) {
    throw new TypeError('request template must contain one request record with a JSON body');
  }
  if (typeof apiKey !== 'string' || !apiKey.trim()) {
    throw new TypeError('apiKey must be a non-empty string');
  }

  const body = structuredClone(requestTemplate.body);
  replaceCapturedConversation(body, messages);
  body.model = model;
  body.reasoning = { ...body.reasoning, effort: reasoningEffort };

  const capturedHeaders = toCapturedHeaders(requestTemplate.headers);
  const { metadata, ids } = createTurnMetadata(capturedHeaders, createId, now);
  const metadataJson = JSON.stringify(metadata);

  body.client_metadata = {
    ...body.client_metadata,
    'x-codex-turn-metadata': metadataJson,
    session_id: ids.sessionId,
    thread_id: ids.threadId,
    turn_id: ids.turnId,
    'x-codex-installation-id': ids.installationId,
    'x-codex-window-id': ids.windowId,
  };
  body.prompt_cache_key = ids.sessionId;

  const headers = Object.fromEntries(
    Object.entries(capturedHeaders).filter(([key]) => FORWARDED_HEADERS.has(key)),
  );
  Object.assign(headers, {
    accept: 'text/event-stream',
    'content-type': 'application/json',
    authorization: authorizationValue(apiKey),
    'x-client-request-id': ids.sessionId,
    'session-id': ids.sessionId,
    'thread-id': ids.threadId,
    'x-codex-window-id': ids.windowId,
    'x-codex-turn-metadata': metadataJson,
  });

  return new Request(createRequestUrl(baseUrl, String(requestTemplate.url ?? '')), {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal,
  });
}

export function requestResponses({ fetchRequest = globalThis.fetch, ...options }) {
  const request = buildResponsesRequest(options);
  return fetchRequest(request);
}
