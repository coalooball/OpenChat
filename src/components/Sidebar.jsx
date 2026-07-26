import { useEffect, useRef, useState } from 'react';
import {
  Ellipsis,
  Link2,
  MessageSquarePlus,
  Moon,
  PanelLeftClose,
  Pencil,
  Pin,
  PinOff,
  Search,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import AppLogo from './AppLogo';

export default function Sidebar({
  conversations,
  activeId,
  open,
  collapsed,
  searchOpen,
  theme,
  onClose,
  onCollapse,
  onNew,
  onImport,
  onSelect,
  onSearchToggle,
  onPin,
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
  const historySections = [
    { id: 'pinned', label: '已置顶', items: filtered.filter((item) => item.pinned) },
    { id: 'recent', label: '对话', items: filtered.filter((item) => !item.pinned) },
  ].filter((section) => section.items.length > 0);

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
          <button className="sidebar-action" onClick={onImport} title="导入 ChatGPT 对话">
            <Link2 size={18} />
            {!collapsed && <span>导入对话</span>}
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
          {!collapsed && filtered.length === 0 && (
            <p className="history-empty">{query ? '没有匹配的对话' : '新对话会出现在这里'}</p>
          )}
          {historySections.map((section) => (
            <section className="history-section" key={section.id} aria-label={section.label}>
              {!collapsed && <div className="history-label">{section.label}</div>}
              {section.items.map((conversation) => (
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
                      {!collapsed && (
                        <>
                          <span>{conversation.title}</span>
                          {conversation.pinned && (
                            <Pin className="history-pin" size={12} aria-label="已置顶" />
                          )}
                        </>
                      )}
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
                          onPin(conversation.id, !conversation.pinned);
                          setMenuId(null);
                        }}
                      >
                        {conversation.pinned ? <PinOff size={15} /> : <Pin size={15} />}
                        {conversation.pinned ? '取消置顶' : '置顶'}
                      </button>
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
            </section>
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
