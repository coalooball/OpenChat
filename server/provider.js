export const DEFAULT_BASE_URL = 'https://code.nextcloud.games';
export const SUPPORTED_MODELS = Object.freeze([
  'gpt-5.6-sol',
  'gpt-5.6-terra',
  'gpt-5.6-luna',
  'gpt-5.5',
]);
export const REASONING_EFFORTS = Object.freeze(['none', 'low', 'medium', 'high', 'xhigh', 'max']);

export function createResponsesUrl(baseUrl = DEFAULT_BASE_URL) {
  const url = new URL(baseUrl);
  const currentPath = url.pathname.replace(/\/+$/, '');
  const apiPath = currentPath.endsWith('/v1') ? currentPath : `${currentPath}/v1`;
  url.pathname = `${apiPath}/responses`;
  url.search = '';
  url.hash = '';
  return url.toString();
}

export function createResponsesBody(messages, requestedModel, reasoningEffort) {
  if (!isSupportedModel(requestedModel)) {
    throw new TypeError(`Unsupported model: ${requestedModel ?? 'missing'}`);
  }
  if (!isSupportedReasoningEffort(requestedModel, reasoningEffort)) {
    throw new TypeError(`Unsupported reasoning effort: ${reasoningEffort ?? 'missing'}`);
  }

  return {
    model: requestedModel,
    reasoning: { effort: reasoningEffort },
    input: messages.map(({ role, content }) => ({ role, content })),
    stream: true,
  };
}

export function isSupportedModel(model) {
  return typeof model === 'string' && SUPPORTED_MODELS.includes(model);
}

export function isSupportedReasoningEffort(model, effort) {
  if (!isSupportedModel(model) || !REASONING_EFFORTS.includes(effort)) return false;
  return model !== 'gpt-5.5' || effort !== 'max';
}

export function splitSseEvents(buffer) {
  const normalized = buffer.replace(/\r\n/g, '\n');
  const blocks = normalized.split('\n\n');
  return { events: blocks.slice(0, -1), remainder: blocks.at(-1) ?? '' };
}

export function parseSseEvent(block) {
  const data = block
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trimStart())
    .join('\n');

  if (!data || data === '[DONE]') return null;
  return JSON.parse(data);
}

export function extractTextDelta(event) {
  if (event?.type === 'response.output_text.delta' && typeof event.delta === 'string') {
    return event.delta;
  }

  const compatibleDelta = event?.choices?.[0]?.delta?.content;
  return typeof compatibleDelta === 'string' ? compatibleDelta : '';
}

export function extractResponseText(response) {
  if (typeof response?.output_text === 'string') return response.output_text;
  if (!Array.isArray(response?.output)) return '';

  return response.output
    .flatMap((item) => (Array.isArray(item?.content) ? item.content : []))
    .filter((item) => item?.type === 'output_text' && typeof item.text === 'string')
    .map((item) => item.text)
    .join('');
}
