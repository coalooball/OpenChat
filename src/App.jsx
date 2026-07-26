import { useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Archive,
  ArrowUp,
  Bot,
  Check,
  ChevronDown,
  Clipboard,
  Ellipsis,
  FileText,
  Gauge,
  Menu,
  MessageSquarePlus,
  Mic,
  Moon,
  Paperclip,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  RotateCcw,
  Search,
  Sparkles,
  Square,
  Sun,
  Trash2,
  X,
} from 'lucide-react';

const STORAGE_KEY = 'chatgpt-web-state-v1';
const MODELS = [
  {
    id: 'gpt-5.6-sol',
    label: 'gpt-5.6-sol',
    description: 'Latest frontier agentic coding model.',
    current: true,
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
const DEFAULT_MODEL = MODELS[0].id;
const REASONING_EFFORTS = [
  { id: 'none', label: 'None', description: '不使用额外推理' },
  { id: 'low', label: 'Low', description: '快速响应' },
  { id: 'medium', label: 'Medium', description: '平衡速度和质量' },
  { id: 'high', label: 'High', description: '更深入推理' },
  { id: 'xhigh', label: 'XHigh', description: '复杂任务' },
  { id: 'max', label: 'Max', description: '最高推理强度' },
];
const DEFAULT_REASONING_EFFORT = 'medium';

function supportsReasoningEffort(model, effort) {
  return (
    REASONING_EFFORTS.some((item) => item.id === effort) &&
    (model !== 'gpt-5.5' || effort !== 'max')
  );
}

const suggestions = [
  { icon: Sparkles, label: '帮我制定一份本周学习计划', tone: 'green' },
  { icon: FileText, label: '把一段文字改得更简洁自然', tone: 'orange' },
  { icon: Bot, label: '解释一个复杂概念', tone: 'blue' },
  { icon: Pencil, label: '写一个 React 组件示例', tone: 'pink' },
];

function createId(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function loadState() {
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

          return { ...conversation, model, reasoningEffort };
        }),
      };
    }
  } catch {
    // Ignore stale local data and start with a clean workspace.
  }
  return { conversations: [], activeId: null };
}

function makeTitle(text) {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > 24 ? `${clean.slice(0, 24)}…` : clean;
}

function AppLogo({ small = false }) {
  return (
    <span className={`app-logo ${small ? 'small' : ''}`} aria-hidden="true">
      <Sparkles size={small ? 15 : 18} strokeWidth={2.1} />
    </span>
  );
}

function Sidebar({
  conversations,
  activeId,
  open,
  collapsed,
  searchOpen,
  theme,
  onClose,
  onCollapse,
  onNew,
  onSelect,
  onSearchToggle,
  onRename,
  onDelete,
  onThemeToggle,
}) {
  const [query, setQuery] = useState('');
  const [menuId, setMenuId] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [draftTitle, setDraftTitle] = useState('');
  const inputRef = useRef(null);

  useEffect(() => {
    if (searchOpen) inputRef.current?.focus();
  }, [searchOpen]);

  const filtered = conversations.filter((item) =>
    item.title.toLowerCase().includes(query.toLowerCase()),
  );

  const submitRename = (conversation) => {
    const title = draftTitle.trim();
    if (title && title !== conversation.title) onRename(conversation.id, title);
    setEditingId(null);
  };

  return (
    <>
      <button
        className={`sidebar-backdrop ${open ? 'visible' : ''}`}
        aria-label="关闭侧栏"
        onClick={onClose}
      />
      <aside className={`sidebar ${open ? 'open' : ''} ${collapsed ? 'collapsed' : ''}`}>
        <div className="sidebar-topline">
          <button className="brand-button" onClick={onNew} title="新对话">
            <AppLogo />
            {!collapsed && <span>ChatGPT</span>}
          </button>
          {!collapsed && (
            <button className="icon-button desktop-only" onClick={onCollapse} title="收起侧栏">
              <PanelLeftClose size={19} />
            </button>
          )}
          <button className="icon-button mobile-only" onClick={onClose} title="关闭侧栏">
            <X size={20} />
          </button>
        </div>

        <nav className="sidebar-actions" aria-label="主要操作">
          <button className="sidebar-action" onClick={onNew} title="新对话">
            <MessageSquarePlus size={18} />
            {!collapsed && <span>新对话</span>}
          </button>
          <button className="sidebar-action" onClick={onSearchToggle} title="搜索对话">
            <Search size={18} />
            {!collapsed && <span>搜索对话</span>}
          </button>
        </nav>

        {!collapsed && searchOpen && (
          <div className="search-box">
            <Search size={15} />
            <input
              ref={inputRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索"
              aria-label="搜索历史对话"
            />
            {query && (
              <button onClick={() => setQuery('')} title="清空搜索">
                <X size={14} />
              </button>
            )}
          </div>
        )}

        <div className="history-list">
          {!collapsed && <div className="history-label">对话</div>}
          {!collapsed && filtered.length === 0 && (
            <p className="history-empty">{query ? '没有匹配的对话' : '新对话会出现在这里'}</p>
          )}
          {filtered.map((conversation) => (
            <div
              className={`history-row ${conversation.id === activeId ? 'active' : ''}`}
              key={conversation.id}
            >
              {editingId === conversation.id ? (
                <input
                  className="rename-input"
                  value={draftTitle}
                  autoFocus
                  onChange={(event) => setDraftTitle(event.target.value)}
                  onBlur={() => submitRename(conversation)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') submitRename(conversation);
                    if (event.key === 'Escape') setEditingId(null);
                  }}
                />
              ) : (
                <button className="history-select" onClick={() => onSelect(conversation.id)}>
                  {collapsed && <span className="history-dot" />}
                  {!collapsed && <span>{conversation.title}</span>}
                </button>
              )}
              {!collapsed && editingId !== conversation.id && (
                <button
                  className="history-menu-button"
                  onClick={() => setMenuId(menuId === conversation.id ? null : conversation.id)}
                  title="对话操作"
                >
                  <Ellipsis size={17} />
                </button>
              )}
              {menuId === conversation.id && (
                <div className="history-menu">
                  <button
                    onClick={() => {
                      setDraftTitle(conversation.title);
                      setEditingId(conversation.id);
                      setMenuId(null);
                    }}
                  >
                    <Pencil size={15} /> 重命名
                  </button>
                  <button
                    onClick={() => {
                      onDelete(conversation.id);
                      setMenuId(null);
                    }}
                    className="danger"
                  >
                    <Trash2 size={15} /> 删除
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>

        <div className="sidebar-footer">
          <button className="profile-button" title="账户">
            <span className="profile-avatar">游</span>
            {!collapsed && (
              <span className="profile-copy">
                <strong>访客账户</strong>
                <small>本地工作区</small>
              </span>
            )}
          </button>
          <button
            className="icon-button theme-button"
            onClick={onThemeToggle}
            title={theme === 'dark' ? '使用浅色模式' : '使用深色模式'}
          >
            {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          </button>
        </div>
      </aside>
    </>
  );
}

function Welcome({ onSuggestion }) {
  return (
    <section className="welcome" aria-labelledby="welcome-title">
      <AppLogo />
      <h1 id="welcome-title">有什么可以帮忙的？</h1>
      <div className="suggestion-grid">
        {suggestions.map(({ icon: Icon, label, tone }) => (
          <button key={label} className="suggestion" onClick={() => onSuggestion(label)}>
            <Icon className={`suggestion-icon ${tone}`} size={18} />
            <span>{label}</span>
            <ArrowUp className="suggestion-arrow" size={15} />
          </button>
        ))}
      </div>
    </section>
  );
}

function Message({ message, isLast, generating, onRegenerate }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    await navigator.clipboard.writeText(message.content);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  };

  if (message.role === 'user') {
    return (
      <article className="message-row user-message">
        <div className="user-bubble">{message.content}</div>
      </article>
    );
  }

  return (
    <article className="message-row assistant-message">
      <AppLogo small />
      <div className="assistant-content">
        {message.content ? (
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{message.content}</ReactMarkdown>
        ) : (
          <span className="thinking" aria-label="正在思考">
            <i />
            <i />
            <i />
          </span>
        )}
        {message.content && !generating && (
          <div className="message-actions">
            <button onClick={copy} title="复制回答">
              {copied ? <Check size={15} /> : <Clipboard size={15} />}
            </button>
            {isLast && (
              <button onClick={onRegenerate} title="重新生成">
                <RotateCcw size={15} />
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

function Composer({ value, onChange, onSend, onStop, generating }) {
  const textareaRef = useRef(null);
  const fileRef = useRef(null);
  const [attachment, setAttachment] = useState(null);
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef(null);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = '0px';
    textarea.style.height = `${Math.min(textarea.scrollHeight, 180)}px`;
  }, [value]);

  const submit = () => {
    if (!value.trim() || generating) return;
    onSend(value.trim());
    setAttachment(null);
  };

  const toggleDictation = () => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      textareaRef.current?.focus();
      return;
    }

    if (listening) {
      recognitionRef.current?.stop();
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = 'zh-CN';
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      const transcript = event.results[0][0].transcript;
      onChange(value ? `${value} ${transcript}` : transcript);
    };
    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;
    setListening(true);
    recognition.start();
  };

  return (
    <div className="composer-area">
      {attachment && (
        <div className="attachment-chip">
          <FileText size={16} />
          <span>{attachment.name}</span>
          <button onClick={() => setAttachment(null)} title="移除附件">
            <X size={14} />
          </button>
        </div>
      )}
      <div className="composer">
        <textarea
          ref={textareaRef}
          value={value}
          rows={1}
          placeholder="给 ChatGPT 发送消息"
          aria-label="消息内容"
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              submit();
            }
          }}
        />
        <div className="composer-toolbar">
          <div className="composer-tools">
            <input
              ref={fileRef}
              type="file"
              hidden
              onChange={(event) => setAttachment(event.target.files?.[0] ?? null)}
            />
            <button onClick={() => fileRef.current?.click()} title="添加附件">
              <Paperclip size={19} />
            </button>
            <button
              className={listening ? 'listening' : ''}
              onClick={toggleDictation}
              title="语音输入"
            >
              <Mic size={19} />
            </button>
          </div>
          {generating ? (
            <button className="send-button active" onClick={onStop} title="停止生成">
              <Square size={13} fill="currentColor" />
            </button>
          ) : (
            <button
              className={`send-button ${value.trim() ? 'active' : ''}`}
              onClick={submit}
              disabled={!value.trim()}
              title="发送消息"
            >
              <ArrowUp size={19} />
            </button>
          )}
        </div>
      </div>
      <p className="disclaimer">ChatGPT 也可能会犯错。请核查重要信息。</p>
    </div>
  );
}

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
  const [theme, setTheme] = useState(() => localStorage.getItem('chatgpt-web-theme') || 'light');
  const abortRef = useRef(null);
  const scrollerRef = useRef(null);

  const activeConversation = conversations.find((item) => item.id === activeId) ?? null;
  const messages = activeConversation?.messages ?? [];
  const activeModel = activeConversation?.model ?? draftModel;
  const activeReasoningEffort = activeConversation?.reasoningEffort ?? draftReasoningEffort;

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ conversations, activeId }));
  }, [conversations, activeId]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('chatgpt-web-theme', theme);
  }, [theme]);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (scroller) scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'smooth' });
  }, [messages, generating]);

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
    updateConversation(activeConversation.id, (conversation) => ({
      ...conversation,
      messages: history,
    }));
    streamReply(activeConversation.id, history, activeModel, activeReasoningEffort);
  };

  const startNew = () => {
    abortRef.current?.abort();
    setActiveId(null);
    setInput('');
    setDraftModel(DEFAULT_MODEL);
    setDraftReasoningEffort(DEFAULT_REASONING_EFFORT);
    setSidebarOpen(false);
  };

  const deleteConversation = (id) => {
    if (id === activeId) {
      abortRef.current?.abort();
      setActiveId(null);
    }
    setConversations((current) => current.filter((conversation) => conversation.id !== id));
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
        onSelect={(id) => {
          abortRef.current?.abort();
          setActiveId(id);
          setSidebarOpen(false);
        }}
        onSearchToggle={() => setSearchOpen((value) => !value)}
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

      <main className="chat-main">
        <header className="chat-header">
          <div className="header-leading">
            <button
              className="icon-button mobile-only"
              onClick={() => setSidebarOpen(true)}
              title="打开侧栏"
            >
              <Menu size={21} />
            </button>
            {sidebarCollapsed && (
              <button
                className="icon-button desktop-only"
                onClick={() => setSidebarCollapsed(false)}
                title="展开侧栏"
              >
                <PanelLeftOpen size={20} />
              </button>
            )}
            <div className="model-picker">
              <button onClick={() => setModelMenuOpen((value) => !value)}>
                <span>{MODELS.find((item) => item.id === activeModel)?.label ?? activeModel}</span>
                <ChevronDown size={16} />
              </button>
              {modelMenuOpen && (
                <div className="model-menu">
                  {MODELS.map((item) => (
                    <button
                      key={item.id}
                      onClick={() => {
                        const nextReasoningEffort = supportsReasoningEffort(
                          item.id,
                          activeReasoningEffort,
                        )
                          ? activeReasoningEffort
                          : DEFAULT_REASONING_EFFORT;
                        if (activeConversation) {
                          updateConversation(activeConversation.id, (conversation) => ({
                            ...conversation,
                            model: item.id,
                            reasoningEffort: nextReasoningEffort,
                          }));
                        } else {
                          setDraftModel(item.id);
                          setDraftReasoningEffort(nextReasoningEffort);
                        }
                      }}
                    >
                      <span>
                        <span className="model-title">
                          <strong>{item.label}</strong>
                          {item.current && <em>Current</em>}
                        </span>
                        <small>{item.description}</small>
                      </span>
                      {item.id === activeModel && <Check size={16} />}
                    </button>
                  ))}
                  <div className="model-menu-divider" />
                  <div className="effort-setting">
                    <div className="effort-heading">
                      <Gauge size={15} />
                      <span>推理强度</span>
                      <strong>{activeReasoningEffort}</strong>
                    </div>
                    <div className="effort-options">
                      {REASONING_EFFORTS.filter((item) =>
                        supportsReasoningEffort(activeModel, item.id),
                      ).map((item) => (
                        <button
                          key={item.id}
                          className={`effort-option ${
                            item.id === activeReasoningEffort ? 'active' : ''
                          }`}
                          title={item.description}
                          onClick={() => {
                            if (activeConversation) {
                              updateConversation(activeConversation.id, (conversation) => ({
                                ...conversation,
                                reasoningEffort: item.id,
                              }));
                            } else {
                              setDraftReasoningEffort(item.id);
                            }
                          }}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
          <button className="temporary-button" onClick={startNew} title="临时对话">
            <Archive size={17} />
            <span>临时对话</span>
          </button>
        </header>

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

        <Composer
          value={input}
          onChange={setInput}
          onSend={sendMessage}
          onStop={() => abortRef.current?.abort()}
          generating={generating}
        />
      </main>
    </div>
  );
}
