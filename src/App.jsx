import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fetchConversations, persistConversations } from './api/conversations';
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
  STORAGE_KEY,
  THEME_STORAGE_KEY,
  createId,
  loadState,
  makeTitle,
} from './config/chat';

export default function App() {
  const initialState = useMemo(loadState, []);
  const [conversations, setConversations] = useState(initialState.conversations);
  const [activeId, setActiveId] = useState(initialState.activeId);
  const [input, setInput] = useState('');
  const [draftModel, setDraftModel] = useState(DEFAULT_MODEL);
  const [draftReasoningEffort, setDraftReasoningEffort] = useState(DEFAULT_REASONING_EFFORT);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [persistenceReady, setPersistenceReady] = useState(false);
  const [activeQuestionId, setActiveQuestionId] = useState(null);
  const [theme, setTheme] = useState(() => localStorage.getItem(THEME_STORAGE_KEY) || 'light');
  const abortRef = useRef(null);
  const scrollerRef = useRef(null);
  const autoFollowRef = useRef(true);
  const persistenceQueueRef = useRef(Promise.resolve());
  const persistenceTimerRef = useRef(null);
  const latestConversationsRef = useRef(conversations);
  const closeImportDialog = useCallback(() => setImportDialogOpen(false), []);

  const activeConversation = conversations.find((item) => item.id === activeId) ?? null;
  const messages = activeConversation?.messages ?? [];
  const activeModel = activeConversation?.model ?? draftModel;
  const activeReasoningEffort = activeConversation?.reasoningEffort ?? draftReasoningEffort;
  const questions = useMemo(
    () => messages.filter((message) => message.role === 'user'),
    [messages],
  );
  const questionIds = questions.map((question) => question.id).join('|');

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ conversations, activeId }));
  }, [conversations, activeId]);

  useEffect(() => {
    let cancelled = false;

    const hydrateConversations = async () => {
      try {
        const storedConversations = await fetchConversations();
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
    if (!persistenceReady) return undefined;

    if (persistenceTimerRef.current !== null) {
      if (generating) return undefined;
      window.clearTimeout(persistenceTimerRef.current);
    }

    persistenceTimerRef.current = window.setTimeout(
      () => {
        persistenceTimerRef.current = null;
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
  }, [conversations, generating, persistenceReady]);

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

  const updateConversation = (id, updater) => {
    setConversations((current) =>
      current.map((conversation) =>
        conversation.id === id ? { ...updater(conversation), updatedAt: Date.now() } : conversation,
      ),
    );
  };

  const streamReply = async (conversationId, history, requestModel, requestReasoningEffort) => {
    const assistantId = createId('assistant');
    const controller = new AbortController();
    abortRef.current = controller;
    setGenerating(true);
    updateConversation(conversationId, (conversation) => ({
      ...conversation,
      messages: [...conversation.messages, { id: assistantId, role: 'assistant', content: '' }],
    }));

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: requestModel,
          reasoningEffort: requestReasoningEffort,
          messages: history.map(({ role, content }) => ({ role, content })),
        }),
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        const payload = await response.json().catch(() => null);
        throw new Error(payload?.error || '服务暂时不可用');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let content = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        content += decoder.decode(value, { stream: true });
        updateConversation(conversationId, (conversation) => ({
          ...conversation,
          messages: conversation.messages.map((message) =>
            message.id === assistantId ? { ...message, content } : message,
          ),
        }));
      }
    } catch (error) {
      if (error.name !== 'AbortError') {
        updateConversation(conversationId, (conversation) => ({
          ...conversation,
          messages: conversation.messages.map((message) =>
            message.id === assistantId
              ? { ...message, content: error.message || '暂时无法连接到服务，请稍后再试。' }
              : message,
          ),
        }));
      }
    } finally {
      abortRef.current = null;
      setGenerating(false);
    }
  };

  const sendMessage = (text) => {
    if (!text.trim() || generating) return;
    const userMessage = { id: createId('user'), role: 'user', content: text.trim() };
    const requestModel = activeModel;
    const requestReasoningEffort = activeReasoningEffort;
    let conversationId = activeConversation?.id;
    let history;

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

    setInput('');
    setSidebarOpen(false);
    streamReply(conversationId, history, requestModel, requestReasoningEffort);
  };

  const regenerate = () => {
    if (!activeConversation || generating) return;
    const lastUserIndex = activeConversation.messages.findLastIndex(
      (message) => message.role === 'user',
    );
    if (lastUserIndex < 0) return;

    const history = activeConversation.messages.slice(0, lastUserIndex + 1);
    autoFollowRef.current = true;
    updateConversation(activeConversation.id, (conversation) => ({
      ...conversation,
      messages: history,
    }));
    streamReply(activeConversation.id, history, activeModel, activeReasoningEffort);
  };

  const startNew = () => {
    abortRef.current?.abort();
    autoFollowRef.current = true;
    setActiveId(null);
    setActiveQuestionId(null);
    setOutlineOpen(false);
    setInput('');
    setDraftModel(DEFAULT_MODEL);
    setDraftReasoningEffort(DEFAULT_REASONING_EFFORT);
    setSidebarOpen(false);
  };

  const selectConversation = (id) => {
    abortRef.current?.abort();
    autoFollowRef.current = true;
    setActiveId(id);
    setOutlineOpen(false);
    setSidebarOpen(false);
  };

  const deleteConversation = (id) => {
    if (id === activeId) {
      abortRef.current?.abort();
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
      .map((message) => ({
        id: createId(message.role),
        role: message.role,
        content: message.content.trim(),
      }));
    if (importedMessages.length === 0) throw new Error('分享页面没有包含可导入的文字消息。');

    abortRef.current?.abort();
    autoFollowRef.current = true;
    setGenerating(false);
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
          modelMenuOpen={modelMenuOpen}
          sidebarCollapsed={sidebarCollapsed}
          onOpenSidebar={() => setSidebarOpen(true)}
          onExpandSidebar={() => setSidebarCollapsed(false)}
          onModelMenuOpenChange={setModelMenuOpen}
          onModelChange={changeModel}
          onReasoningEffortChange={changeReasoningEffort}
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
              {messages.map((message, index) => (
                <Message
                  key={message.id}
                  message={message}
                  isLast={index === messages.length - 1}
                  generating={generating && index === messages.length - 1}
                  onRegenerate={regenerate}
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
          value={input}
          onChange={setInput}
          onSend={sendMessage}
          onStop={() => abortRef.current?.abort()}
          generating={generating}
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
