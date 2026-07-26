import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  compactConversationContext,
  fetchConversations,
  persistConversations,
} from './api/conversations';
import ChatHeader from './components/ChatHeader';
import Composer from './components/Composer';
import ConversationOutline from './components/ConversationOutline';
import ImportDialog from './components/ImportDialog';
import Message from './components/Message';
import Sidebar from './components/Sidebar';
import Welcome from './components/Welcome';
import {
  DEFAULT_MODEL,
  DEFAULT_REASONING_EFFORT,
  COMPACT_SETTINGS_STORAGE_KEY,
  STORAGE_KEY,
  THEME_STORAGE_KEY,
  createId,
  getCompactedMessageCount,
  loadCompactSettings,
  loadState,
  makeTitle,
  normalizeCompactSettings,
  normalizeMessages,
  toRequestMessages,
} from './config/chat';

export default function App() {
  const initialState = useMemo(loadState, []);
  const [conversations, setConversations] = useState(initialState.conversations);
  const [activeId, setActiveId] = useState(initialState.activeId);
  const [composerResetKey, setComposerResetKey] = useState(0);
  const [draftModel, setDraftModel] = useState(DEFAULT_MODEL);
  const [draftReasoningEffort, setDraftReasoningEffort] = useState(DEFAULT_REASONING_EFFORT);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [compactMenuOpen, setCompactMenuOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [compacting, setCompacting] = useState(false);
  const [contextNotice, setContextNotice] = useState('');
  const [generatingMessageId, setGeneratingMessageId] = useState(null);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [persistenceReady, setPersistenceReady] = useState(false);
  const [activeQuestionId, setActiveQuestionId] = useState(null);
  const [theme, setTheme] = useState(() => localStorage.getItem(THEME_STORAGE_KEY) || 'light');
  const [compactSettings, setCompactSettings] = useState(loadCompactSettings);
  const abortRef = useRef(null);
  const compactAbortRef = useRef(null);
  const scrollerRef = useRef(null);
  const autoFollowRef = useRef(true);
  const persistenceQueueRef = useRef(Promise.resolve());
  const persistenceTimerRef = useRef(null);
  const latestConversationsRef = useRef(conversations);
  const latestActiveIdRef = useRef(activeId);
  const closeImportDialog = useCallback(() => setImportDialogOpen(false), []);

  const activeConversation = conversations.find((item) => item.id === activeId) ?? null;
  const messages = activeConversation?.messages ?? [];
  const activeModel = activeConversation?.model ?? draftModel;
  const activeReasoningEffort = activeConversation?.reasoningEffort ?? draftReasoningEffort;
  const activeCompactedMessageCount = getCompactedMessageCount(activeConversation);
  const questions = useMemo(
    () => messages.filter((message) => message.role === 'user'),
    [messages],
  );
  const questionIds = questions.map((question) => question.id).join('|');

  useEffect(() => {
    let cancelled = false;

    const hydrateConversations = async () => {
      try {
        const storedConversations = (await fetchConversations()).map((conversation) => ({
          ...conversation,
          messages: normalizeMessages(conversation.messages),
        }));
        if (cancelled) return;

        if (storedConversations.length > 0) {
          setConversations(storedConversations);
          setActiveId((current) =>
            storedConversations.some((conversation) => conversation.id === current)
              ? current
              : storedConversations[0].id,
          );
        } else if (initialState.conversations.length > 0) {
          await persistConversations(initialState.conversations);
        }
      } catch (error) {
        console.error('Conversation hydration failed:', error);
      } finally {
        if (!cancelled) setPersistenceReady(true);
      }
    };

    hydrateConversations();
    return () => {
      cancelled = true;
    };
  }, [initialState]);

  useEffect(() => {
    latestConversationsRef.current = conversations;
    latestActiveIdRef.current = activeId;
    if (!persistenceReady) return undefined;

    if (persistenceTimerRef.current !== null) {
      if (generating) return undefined;
      window.clearTimeout(persistenceTimerRef.current);
    }

    persistenceTimerRef.current = window.setTimeout(
      () => {
        persistenceTimerRef.current = null;
        localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({
            conversations: latestConversationsRef.current,
            activeId: latestActiveIdRef.current,
          }),
        );
        persistenceQueueRef.current = persistenceQueueRef.current
          .catch(() => undefined)
          .then(() => persistConversations(latestConversationsRef.current))
          .catch((error) => {
            console.error('Conversation persistence failed:', error);
          });
      },
      generating ? 800 : 0,
    );

    return undefined;
  }, [activeId, conversations, generating, persistenceReady]);

  useEffect(
    () => () => {
      if (persistenceTimerRef.current !== null) {
        window.clearTimeout(persistenceTimerRef.current);
      }
    },
    [],
  );

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem(COMPACT_SETTINGS_STORAGE_KEY, JSON.stringify(compactSettings));
  }, [compactSettings]);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (scroller && autoFollowRef.current) {
      scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'smooth' });
    }
  }, [messages, generating]);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || questions.length === 0) {
      setActiveQuestionId(null);
      return undefined;
    }

    const updateActiveQuestion = () => {
      const threshold =
        scroller.getBoundingClientRect().top + Math.min(scroller.clientHeight * 0.28, 180);
      let nextQuestionId = questions[0].id;

      for (const question of questions) {
        const message = document.getElementById(`message-${question.id}`);
        if (message && message.getBoundingClientRect().top <= threshold) {
          nextQuestionId = question.id;
        } else {
          break;
        }
      }

      setActiveQuestionId((current) => (current === nextQuestionId ? current : nextQuestionId));
      const distanceFromBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
      if (distanceFromBottom < 96) autoFollowRef.current = true;
    };

    const stopAutoFollow = () => {
      autoFollowRef.current = false;
    };

    const animationFrame = window.requestAnimationFrame(updateActiveQuestion);
    scroller.addEventListener('scroll', updateActiveQuestion, { passive: true });
    scroller.addEventListener('wheel', stopAutoFollow, { passive: true });
    scroller.addEventListener('touchstart', stopAutoFollow, { passive: true });
    scroller.addEventListener('pointerdown', stopAutoFollow, { passive: true });
    return () => {
      window.cancelAnimationFrame(animationFrame);
      scroller.removeEventListener('scroll', updateActiveQuestion);
      scroller.removeEventListener('wheel', stopAutoFollow);
      scroller.removeEventListener('touchstart', stopAutoFollow);
      scroller.removeEventListener('pointerdown', stopAutoFollow);
    };
    // The question IDs are the stable dependency for scroll targets during streaming updates.
  }, [activeId, questionIds]);

  const updateConversation = useCallback((id, updater) => {
    setConversations((current) =>
      current.map((conversation) =>
        conversation.id === id ? { ...updater(conversation), updatedAt: Date.now() } : conversation,
      ),
    );
  }, []);

  const compactHistory = async (conversation, history, force) => {
    const compactedMessageCount = getCompactedMessageCount(conversation, history);
    const controller = new AbortController();
    compactAbortRef.current = controller;
    const result = await compactConversationContext({
      messages: toRequestMessages(history.slice(compactedMessageCount)),
      contextSummary: conversation?.contextSummary ?? null,
      model: conversation?.model ?? activeModel,
      reasoningEffort: conversation?.reasoningEffort ?? activeReasoningEffort,
      force,
      ...compactSettings,
      signal: controller.signal,
    });

    if (!result.compacted) {
      return {
        contextSummary: conversation?.contextSummary ?? null,
        compactedMessageCount,
        compacted: false,
      };
    }

    const nextCompactedMessageCount = compactedMessageCount + result.coveredMessageCount;
    const contextState = {
      contextSummary: result.contextSummary,
      compactedMessageCount: nextCompactedMessageCount,
      compactedAt: result.compactedAt,
      compacted: true,
    };
    updateConversation(conversation.id, (current) => ({ ...current, ...contextState }));
    return contextState;
  };

  const compactActiveConversation = async () => {
    if (generating || compacting) return;
    if (
      !activeConversation ||
      !activeConversation.messages.some((message) => message.role === 'assistant')
    ) {
      setContextNotice('当前没有可压缩的完整会话轮次。');
      return;
    }
    if (getCompactedMessageCount(activeConversation) >= activeConversation.messages.length) {
      setContextNotice('当前上下文已经是最新的压缩状态。');
      return;
    }

    setCompacting(true);
    setContextNotice('');
    try {
      const result = await compactHistory(activeConversation, activeConversation.messages, true);
      setContextNotice(
        result.compacted
          ? `上下文已压缩，共覆盖 ${result.compactedMessageCount} 条历史消息。`
          : '当前没有可压缩的完整会话轮次。',
      );
    } catch (error) {
      if (error.name !== 'AbortError') {
        setContextNotice(error.message || '上下文压缩失败，请稍后重试。');
      }
    } finally {
      compactAbortRef.current = null;
      setCompacting(false);
    }
  };

  const streamReply = async (
    conversationId,
    history,
    requestModel,
    requestReasoningEffort,
    targetAssistantId = null,
    contextState = null,
  ) => {
    const assistantId = targetAssistantId ?? createId('assistant');
    const variantId = createId('response');
    const controller = new AbortController();
    abortRef.current = controller;
    setGenerating(true);
    setGeneratingMessageId(assistantId);
    updateConversation(conversationId, (conversation) => ({
      ...conversation,
      messages: targetAssistantId
        ? conversation.messages.map((message) =>
            message.id === assistantId
              ? {
                  ...message,
                  content: '',
                  variants: [...message.variants, { id: variantId, content: '' }],
                  activeVariantId: variantId,
                }
              : message,
          )
        : [
            ...conversation.messages,
            {
              id: assistantId,
              role: 'assistant',
              content: '',
              variants: [{ id: variantId, content: '' }],
              activeVariantId: variantId,
            },
          ],
    }));

    const updateVariant = (content) => {
      updateConversation(conversationId, (conversation) => ({
        ...conversation,
        messages: conversation.messages.map((message) =>
          message.id === assistantId
            ? {
                ...message,
                content: message.activeVariantId === variantId ? content : message.content,
                variants: message.variants.map((variant) =>
                  variant.id === variantId ? { ...variant, content } : variant,
                ),
              }
            : message,
        ),
      }));
    };

    let content = '';

    try {
      let compactedMessageCount = getCompactedMessageCount(contextState, history);
      let requestHistory = history.slice(compactedMessageCount);
      let contextSummary = contextState?.contextSummary ?? null;
      if (requestHistory.length === 0 || requestHistory.at(-1)?.role !== 'user') {
        compactedMessageCount = 0;
        requestHistory = history;
        contextSummary = null;
      }

      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: requestModel,
          reasoningEffort: requestReasoningEffort,
          messages: toRequestMessages(requestHistory),
          contextSummary,
        }),
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        const payload = await response.json().catch(() => null);
        throw new Error(payload?.error || '服务暂时不可用');
      }

      const droppedMessages = Number(
        response.headers.get('X-OpenChat-Context-Dropped-Messages') ?? 0,
      );
      const truncatedLatestMessage =
        response.headers.get('X-OpenChat-Context-Truncated') === 'true';
      if (truncatedLatestMessage) {
        setContextNotice('最新消息超过上下文上限，模型收到的是保留首尾后的精简版本。');
      } else if (droppedMessages > 0) {
        setContextNotice(`上下文超限，已通过滑动窗口省略 ${droppedMessages} 条较早消息。`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        content += decoder.decode(value, { stream: true });
        updateVariant(content);
      }
    } catch (error) {
      if (error.name === 'AbortError' && !content) {
        updateVariant('已停止生成。');
      } else if (error.name !== 'AbortError') {
        updateVariant(error.message || '暂时无法连接到服务，请稍后再试。');
      }
    } finally {
      abortRef.current = null;
      setGenerating(false);
      setGeneratingMessageId(null);
    }
  };

  const sendMessage = async (text) => {
    if (!text.trim() || generating || compacting) return;
    if (text.trim().toLowerCase() === '/compact') {
      await compactActiveConversation();
      return;
    }

    const userMessage = { id: createId('user'), role: 'user', content: text.trim() };
    const requestModel = activeModel;
    const requestReasoningEffort = activeReasoningEffort;
    let conversationId = activeConversation?.id;
    let history;
    let contextState = activeConversation;

    autoFollowRef.current = true;
    setActiveQuestionId(userMessage.id);

    if (activeConversation) {
      history = [...activeConversation.messages, userMessage];
      updateConversation(conversationId, (conversation) => ({
        ...conversation,
        messages: history,
      }));
    } else {
      conversationId = createId('chat');
      history = [userMessage];
      setConversations((current) => [
        {
          id: conversationId,
          title: makeTitle(text),
          createdAt: Date.now(),
          updatedAt: Date.now(),
          model: requestModel,
          reasoningEffort: requestReasoningEffort,
          messages: history,
        },
        ...current,
      ]);
      setActiveId(conversationId);
    }

    setSidebarOpen(false);
    if (activeConversation) {
      setCompacting(true);
      try {
        contextState = await compactHistory(activeConversation, history, false);
        if (contextState.compacted) {
          setContextNotice(
            `已自动摘要上下文，共覆盖 ${contextState.compactedMessageCount} 条历史消息。`,
          );
        }
      } catch (error) {
        if (error.name === 'AbortError') return;
        setContextNotice('自动摘要失败，本轮已改用受限滑动窗口。');
      } finally {
        compactAbortRef.current = null;
        setCompacting(false);
      }
    }

    streamReply(conversationId, history, requestModel, requestReasoningEffort, null, contextState);
  };

  const regenerate = useCallback(
    (assistantId) => {
      if (!activeConversation || generating || compacting) return;
      const assistantIndex = activeConversation.messages.findIndex(
        (message) => message.id === assistantId && message.role === 'assistant',
      );
      if (assistantIndex < 1 || activeConversation.messages[assistantIndex - 1].role !== 'user')
        return;

      const history = activeConversation.messages.slice(0, assistantIndex);
      const compactedMessageCount = getCompactedMessageCount(activeConversation);
      const contextState =
        assistantIndex <= compactedMessageCount
          ? { contextSummary: null, compactedMessageCount: 0 }
          : activeConversation;
      if (assistantIndex <= compactedMessageCount) {
        updateConversation(activeConversation.id, (conversation) => ({
          ...conversation,
          contextSummary: null,
          compactedMessageCount: 0,
          compactedAt: null,
        }));
        setContextNotice('旧回答已重新生成，先前摘要已失效。');
      }
      autoFollowRef.current = false;
      streamReply(
        activeConversation.id,
        history,
        activeModel,
        activeReasoningEffort,
        assistantId,
        contextState,
      );
    },
    [activeConversation, activeModel, activeReasoningEffort, compacting, generating],
  );

  const selectResponseVariant = useCallback(
    (assistantId, variantId) => {
      if (!activeConversation || generating || compacting) return;
      const assistantIndex = activeConversation.messages.findIndex(
        (message) => message.id === assistantId && message.role === 'assistant',
      );
      const invalidatesSummary =
        assistantIndex >= 0 && assistantIndex < getCompactedMessageCount(activeConversation);
      updateConversation(activeConversation.id, (conversation) => ({
        ...conversation,
        ...(invalidatesSummary
          ? { contextSummary: null, compactedMessageCount: 0, compactedAt: null }
          : {}),
        messages: conversation.messages.map((message) => {
          if (message.id !== assistantId || message.role !== 'assistant') return message;
          const variant = message.variants.find((item) => item.id === variantId);
          return variant
            ? { ...message, content: variant.content, activeVariantId: variant.id }
            : message;
        }),
      }));
      if (invalidatesSummary) setContextNotice('旧回答分支已更改，先前摘要已失效。');
    },
    [activeConversation, compacting, generating, updateConversation],
  );

  const startNew = () => {
    abortRef.current?.abort();
    compactAbortRef.current?.abort();
    setGeneratingMessageId(null);
    setCompacting(false);
    autoFollowRef.current = true;
    setActiveId(null);
    setActiveQuestionId(null);
    setOutlineOpen(false);
    setCompactMenuOpen(false);
    setContextNotice('');
    setComposerResetKey((value) => value + 1);
    setDraftModel(DEFAULT_MODEL);
    setDraftReasoningEffort(DEFAULT_REASONING_EFFORT);
    setSidebarOpen(false);
  };

  const selectConversation = (id) => {
    abortRef.current?.abort();
    compactAbortRef.current?.abort();
    setCompacting(false);
    autoFollowRef.current = true;
    setActiveId(id);
    setOutlineOpen(false);
    setCompactMenuOpen(false);
    setContextNotice('');
    setComposerResetKey((value) => value + 1);
    setSidebarOpen(false);
  };

  const deleteConversation = (id) => {
    if (id === activeId) {
      abortRef.current?.abort();
      compactAbortRef.current?.abort();
      setCompacting(false);
      setActiveId(null);
      setOutlineOpen(false);
    }
    setConversations((current) => current.filter((conversation) => conversation.id !== id));
  };

  const importConversation = async (url) => {
    const response = await fetch('/api/import/chatgpt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) throw new Error(payload?.error || '导入失败，请稍后重试。');
    if (!Array.isArray(payload?.messages) || payload.messages.length === 0) {
      throw new Error('分享页面没有包含可导入的消息。');
    }

    const now = Date.now();
    const conversationId = createId('chat');
    const importedMessages = payload.messages
      .filter(
        (message) =>
          ['user', 'assistant'].includes(message?.role) &&
          typeof message?.content === 'string' &&
          message.content.trim(),
      )
      .map((message) => {
        const id = createId(message.role);
        const content = message.content.trim();
        if (message.role === 'user') return { id, role: message.role, content };

        const variantId = createId('response');
        return {
          id,
          role: message.role,
          content,
          variants: [{ id: variantId, content }],
          activeVariantId: variantId,
        };
      });
    if (importedMessages.length === 0) throw new Error('分享页面没有包含可导入的文字消息。');

    abortRef.current?.abort();
    compactAbortRef.current?.abort();
    autoFollowRef.current = true;
    setGenerating(false);
    setCompacting(false);
    setGeneratingMessageId(null);
    setConversations((current) => [
      {
        id: conversationId,
        title: payload.title || makeTitle(importedMessages[0].content),
        createdAt: Number.isFinite(payload.createdAt) ? payload.createdAt : now,
        updatedAt: now,
        importedAt: now,
        sourceUrl: payload.sourceUrl,
        model: DEFAULT_MODEL,
        reasoningEffort: DEFAULT_REASONING_EFFORT,
        messages: importedMessages,
      },
      ...current,
    ]);
    setActiveId(conversationId);
    setComposerResetKey((value) => value + 1);
    setActiveQuestionId(importedMessages.find((message) => message.role === 'user')?.id ?? null);
    setOutlineOpen(false);
    setSidebarOpen(false);
  };

  const jumpToQuestion = (questionId) => {
    const message = document.getElementById(`message-${questionId}`);
    const scroller = scrollerRef.current;
    if (!message || !scroller) return;

    autoFollowRef.current = false;
    setActiveQuestionId(questionId);
    setOutlineOpen(false);
    const targetTop =
      scroller.scrollTop +
      message.getBoundingClientRect().top -
      scroller.getBoundingClientRect().top -
      24;
    scroller.scrollTo({ top: targetTop, behavior: 'smooth' });
  };

  const changeModel = (model, reasoningEffort) => {
    if (activeConversation) {
      updateConversation(activeConversation.id, (conversation) => ({
        ...conversation,
        model,
        reasoningEffort,
      }));
    } else {
      setDraftModel(model);
      setDraftReasoningEffort(reasoningEffort);
    }
  };

  const changeReasoningEffort = (reasoningEffort) => {
    if (activeConversation) {
      updateConversation(activeConversation.id, (conversation) => ({
        ...conversation,
        reasoningEffort,
      }));
    } else {
      setDraftReasoningEffort(reasoningEffort);
    }
  };

  return (
    <div className={`app-shell ${sidebarCollapsed ? 'sidebar-is-collapsed' : ''}`}>
      <Sidebar
        conversations={conversations}
        activeId={activeId}
        open={sidebarOpen}
        collapsed={sidebarCollapsed}
        searchOpen={searchOpen}
        theme={theme}
        onClose={() => setSidebarOpen(false)}
        onCollapse={() => setSidebarCollapsed(true)}
        onNew={startNew}
        onImport={() => {
          setImportDialogOpen(true);
          setSidebarOpen(false);
        }}
        onSelect={selectConversation}
        onSearchToggle={() => setSearchOpen((value) => !value)}
        onPin={(id, pinned) =>
          setConversations((current) =>
            current.map((conversation) =>
              conversation.id === id ? { ...conversation, pinned } : conversation,
            ),
          )
        }
        onRename={(id, title) =>
          setConversations((current) =>
            current.map((conversation) =>
              conversation.id === id ? { ...conversation, title } : conversation,
            ),
          )
        }
        onDelete={deleteConversation}
        onThemeToggle={() => setTheme((value) => (value === 'dark' ? 'light' : 'dark'))}
      />

      <main className={`chat-main ${questions.length >= 2 ? 'has-outline' : ''}`}>
        <ChatHeader
          activeModel={activeModel}
          activeReasoningEffort={activeReasoningEffort}
          sourceUrl={activeConversation?.sourceUrl}
          compactMenuOpen={compactMenuOpen}
          compactSettings={compactSettings}
          compacting={compacting}
          compactDisabled={generating}
          messageCount={messages.length}
          compactedMessageCount={activeCompactedMessageCount}
          modelMenuOpen={modelMenuOpen}
          sidebarCollapsed={sidebarCollapsed}
          onOpenSidebar={() => setSidebarOpen(true)}
          onExpandSidebar={() => setSidebarCollapsed(false)}
          onModelMenuOpenChange={setModelMenuOpen}
          onModelChange={changeModel}
          onReasoningEffortChange={changeReasoningEffort}
          onCompactMenuOpenChange={setCompactMenuOpen}
          onCompactSettingsChange={(settings) =>
            setCompactSettings(normalizeCompactSettings(settings))
          }
          onCompact={compactActiveConversation}
          onStartNew={startNew}
        />

        <div
          className={`chat-scroller ${messages.length === 0 ? 'is-empty' : ''}`}
          ref={scrollerRef}
        >
          {messages.length === 0 ? (
            <Welcome onSuggestion={sendMessage} />
          ) : (
            <div className="messages">
              {messages.map((message) => (
                <Message
                  key={message.id}
                  message={message}
                  generating={generating && message.id === generatingMessageId}
                  interactionDisabled={generating || compacting}
                  onRegenerate={regenerate}
                  onVariantChange={selectResponseVariant}
                />
              ))}
            </div>
          )}
        </div>

        <ConversationOutline
          questions={questions}
          activeQuestionId={activeQuestionId}
          open={outlineOpen}
          onToggle={setOutlineOpen}
          onJump={jumpToQuestion}
        />

        <Composer
          onSend={sendMessage}
          onStop={() => {
            abortRef.current?.abort();
            compactAbortRef.current?.abort();
          }}
          generating={generating || compacting}
          contextNotice={contextNotice}
          onDismissContextNotice={() => setContextNotice('')}
          resetKey={composerResetKey}
        />
      </main>

      <ImportDialog
        open={importDialogOpen}
        onClose={closeImportDialog}
        onImport={importConversation}
      />
    </div>
  );
}
