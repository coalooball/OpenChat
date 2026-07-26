async function readResponse(response, fallbackMessage) {
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.error || fallbackMessage);
  return payload;
}

export async function fetchConversations() {
  const response = await fetch('/api/conversations', { cache: 'no-store' });
  const payload = await readResponse(response, '无法从数据库读取对话。');

  if (!Array.isArray(payload?.conversations)) {
    throw new Error('数据库返回了无效的对话数据。');
  }

  return payload.conversations;
}

export async function persistConversations(conversations) {
  const response = await fetch('/api/conversations', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ conversations }),
  });

  return readResponse(response, '无法将对话保存到数据库。');
}

export async function compactConversationContext({ signal, ...payload }) {
  const response = await fetch('/api/context/compact', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });

  return readResponse(response, '无法压缩当前对话的上下文。');
}
