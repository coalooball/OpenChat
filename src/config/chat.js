export const STORAGE_KEY = 'chatgpt-web-state-v1';
export const THEME_STORAGE_KEY = 'chatgpt-web-theme';
export const COMPACT_SETTINGS_STORAGE_KEY = 'chatgpt-web-compact-settings';
export const DEFAULT_COMPACT_SETTINGS = Object.freeze({
  triggerMode: 'turns',
  turnThreshold: 12,
  tokenThreshold: 32_000,
});

export const MODELS = [
  {
    id: 'gpt-5.6-sol',
    label: 'gpt-5.6-sol',
    description: 'Latest frontier agentic coding model.',
  },
  {
    id: 'gpt-5.6-terra',
    label: 'gpt-5.6-terra',
    description: 'Balanced agentic coding model for everyday work.',
  },
  {
    id: 'gpt-5.6-luna',
    label: 'gpt-5.6-luna',
    description: 'Fast and affordable agentic coding model.',
  },
  {
    id: 'gpt-5.5',
    label: 'gpt-5.5',
    description: 'A new class of intelligence for coding and professional work.',
  },
];

export const DEFAULT_MODEL = MODELS[0].id;
export const REASONING_EFFORTS = [
  { id: 'none', label: 'None', description: '不使用额外推理' },
  { id: 'low', label: 'Low', description: '快速响应' },
  { id: 'medium', label: 'Medium', description: '平衡速度和质量' },
  { id: 'high', label: 'High', description: '更深入推理' },
  { id: 'xhigh', label: 'XHigh', description: '复杂任务' },
  { id: 'max', label: 'Max', description: '最高推理强度' },
];
export const DEFAULT_REASONING_EFFORT = 'medium';

export function supportsReasoningEffort(model, effort) {
  return (
    REASONING_EFFORTS.some((item) => item.id === effort) &&
    (model !== 'gpt-5.5' || effort !== 'max')
  );
}

export function createId(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function normalizeMessage(message) {
  if (message?.role !== 'assistant') return message;

  const legacyContent = typeof message.content === 'string' ? message.content : '';
  const variants = Array.isArray(message.variants)
    ? message.variants.filter(
        (variant) =>
          variant &&
          typeof variant.id === 'string' &&
          variant.id.trim() &&
          typeof variant.content === 'string',
      )
    : [];
  const normalizedVariants = variants.length
    ? variants.map(({ id, content }) => ({ id, content }))
    : [{ id: message.id, content: legacyContent }];
  const activeVariant =
    normalizedVariants.find((variant) => variant.id === message.activeVariantId) ??
    normalizedVariants.at(-1);

  return {
    ...message,
    content: activeVariant.content,
    variants: normalizedVariants,
    activeVariantId: activeVariant.id,
  };
}

export function normalizeMessages(messages) {
  return Array.isArray(messages) ? messages.map(normalizeMessage) : [];
}

export function normalizeCompactSettings(settings) {
  const turnThreshold = Number(settings?.turnThreshold);
  const tokenThreshold = Number(settings?.tokenThreshold);
  return {
    triggerMode: settings?.triggerMode === 'tokens' ? 'tokens' : 'turns',
    turnThreshold:
      Number.isSafeInteger(turnThreshold) && turnThreshold >= 2 && turnThreshold <= 100
        ? turnThreshold
        : DEFAULT_COMPACT_SETTINGS.turnThreshold,
    tokenThreshold:
      Number.isSafeInteger(tokenThreshold) && tokenThreshold >= 1_000 && tokenThreshold <= 200_000
        ? tokenThreshold
        : DEFAULT_COMPACT_SETTINGS.tokenThreshold,
  };
}

export function loadCompactSettings() {
  try {
    return normalizeCompactSettings(JSON.parse(localStorage.getItem(COMPACT_SETTINGS_STORAGE_KEY)));
  } catch {
    return { ...DEFAULT_COMPACT_SETTINGS };
  }
}

export function toRequestMessages(messages) {
  return normalizeMessages(messages).map(({ role, content }) => ({ role, content }));
}

export function getCompactedMessageCount(conversation, history = conversation?.messages ?? []) {
  const count = conversation?.contextSummary ? conversation.compactedMessageCount : 0;
  return Number.isSafeInteger(count) && count >= 0 && count <= history.length ? count : 0;
}

export function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (Array.isArray(saved?.conversations)) {
      return {
        ...saved,
        conversations: saved.conversations.map((conversation) => {
          const model = MODELS.some((item) => item.id === conversation.model)
            ? conversation.model
            : DEFAULT_MODEL;
          const reasoningEffort = supportsReasoningEffort(model, conversation.reasoningEffort)
            ? conversation.reasoningEffort
            : DEFAULT_REASONING_EFFORT;

          return {
            ...conversation,
            model,
            reasoningEffort,
            pinned: conversation.pinned === true,
            messages: normalizeMessages(conversation.messages),
          };
        }),
      };
    }
  } catch {
    // Ignore stale local data and start with a clean workspace.
  }

  return { conversations: [], activeId: null };
}

export function makeTitle(text) {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > 24 ? `${clean.slice(0, 24)}…` : clean;
}
