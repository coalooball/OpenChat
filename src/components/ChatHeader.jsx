import { useEffect, useRef } from 'react';
import {
  Archive,
  Check,
  ChevronDown,
  ExternalLink,
  Gauge,
  Menu,
  PanelLeftOpen,
} from 'lucide-react';
import CompactMenu from './CompactMenu';
import {
  DEFAULT_REASONING_EFFORT,
  MODELS,
  REASONING_EFFORTS,
  supportsReasoningEffort,
} from '../config/chat';

export default function ChatHeader({
  activeModel,
  activeReasoningEffort,
  sourceUrl,
  compactMenuOpen,
  compactSettings,
  compacting,
  compactDisabled,
  messageCount,
  compactedMessageCount,
  modelMenuOpen,
  sidebarCollapsed,
  onOpenSidebar,
  onExpandSidebar,
  onModelMenuOpenChange,
  onModelChange,
  onReasoningEffortChange,
  onCompactMenuOpenChange,
  onCompactSettingsChange,
  onCompact,
  onStartNew,
}) {
  const modelPickerRef = useRef(null);
  const modelTriggerRef = useRef(null);

  useEffect(() => {
    if (!modelMenuOpen) return undefined;

    const closeOnOutsideClick = (event) => {
      if (!modelPickerRef.current?.contains(event.target)) {
        onModelMenuOpenChange(false);
      }
    };
    const closeOnEscape = (event) => {
      if (event.key !== 'Escape') return;
      onModelMenuOpenChange(false);
      modelTriggerRef.current?.focus();
    };

    document.addEventListener('pointerdown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [modelMenuOpen, onModelMenuOpenChange]);

  return (
    <header className="chat-header">
      <div className="header-leading">
        <button className="icon-button mobile-only" onClick={onOpenSidebar} title="打开侧栏">
          <Menu size={21} />
        </button>
        {sidebarCollapsed && (
          <button className="icon-button desktop-only" onClick={onExpandSidebar} title="展开侧栏">
            <PanelLeftOpen size={20} />
          </button>
        )}
        <div ref={modelPickerRef} className="model-picker">
          <button
            ref={modelTriggerRef}
            onClick={() => onModelMenuOpenChange(!modelMenuOpen)}
            aria-haspopup="true"
            aria-expanded={modelMenuOpen}
          >
            <span>{MODELS.find((item) => item.id === activeModel)?.label ?? activeModel}</span>
            <ChevronDown size={16} />
          </button>
          {modelMenuOpen && (
            <div className="model-menu">
              {MODELS.map((item) => {
                const nextReasoningEffort = supportsReasoningEffort(item.id, activeReasoningEffort)
                  ? activeReasoningEffort
                  : DEFAULT_REASONING_EFFORT;

                return (
                  <button key={item.id} onClick={() => onModelChange(item.id, nextReasoningEffort)}>
                    <span>
                      <span className="model-title">
                        <strong>{item.label}</strong>
                        {item.id === activeModel && <em>Current</em>}
                      </span>
                      <small>{item.description}</small>
                    </span>
                    {item.id === activeModel && <Check size={16} />}
                  </button>
                );
              })}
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
                      onClick={() => onReasoningEffortChange(item.id)}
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
      <div className="header-actions">
        <CompactMenu
          open={compactMenuOpen}
          onOpenChange={onCompactMenuOpenChange}
          settings={compactSettings}
          onSettingsChange={onCompactSettingsChange}
          onCompact={onCompact}
          compacting={compacting}
          disabled={compactDisabled}
          messageCount={messageCount}
          compactedMessageCount={compactedMessageCount}
        />
        {sourceUrl && (
          <a
            className="icon-button source-link"
            href={sourceUrl}
            target="_blank"
            rel="noreferrer"
            title="打开原始分享链接"
          >
            <ExternalLink size={18} />
          </a>
        )}
        <button className="temporary-button" onClick={onStartNew} title="临时对话">
          <Archive size={17} />
          <span>临时对话</span>
        </button>
      </div>
    </header>
  );
}
