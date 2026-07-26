export const STORAGE_KEY = 'chatgpt-web-state-v1';
export const THEME_STORAGE_KEY = 'chatgpt-web-theme';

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

          return { ...conversation, model, reasoningEffort, pinned: conversation.pinned === true };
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
