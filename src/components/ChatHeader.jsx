import { Archive, Check, ChevronDown, Gauge, Menu, PanelLeftOpen } from 'lucide-react';
import {
  DEFAULT_REASONING_EFFORT,
  MODELS,
  REASONING_EFFORTS,
  supportsReasoningEffort,
} from '../config/chat';

export default function ChatHeader({
  activeModel,
  activeReasoningEffort,
  modelMenuOpen,
  sidebarCollapsed,
  onOpenSidebar,
  onExpandSidebar,
  onToggleModelMenu,
  onModelChange,
  onReasoningEffortChange,
  onStartNew,
}) {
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
        <div className="model-picker">
          <button onClick={onToggleModelMenu}>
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
                        {item.current && <em>Current</em>}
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
      <button className="temporary-button" onClick={onStartNew} title="临时对话">
        <Archive size={17} />
        <span>临时对话</span>
      </button>
    </header>
  );
}
