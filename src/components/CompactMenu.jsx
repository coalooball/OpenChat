import { useEffect, useRef } from 'react';
import { LoaderCircle, Minimize2 } from 'lucide-react';

export default function CompactMenu({
  open,
  onOpenChange,
  settings,
  onSettingsChange,
  onCompact,
  compacting,
  disabled,
  messageCount,
  compactedMessageCount,
}) {
  const menuRef = useRef(null);
  const triggerRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;

    const closeOnOutsideClick = (event) => {
      if (!menuRef.current?.contains(event.target)) onOpenChange(false);
    };
    const closeOnEscape = (event) => {
      if (event.key !== 'Escape') return;
      onOpenChange(false);
      triggerRef.current?.focus();
    };

    document.addEventListener('pointerdown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [onOpenChange, open]);

  return (
    <div ref={menuRef} className="compact-menu-wrap">
      <button
        ref={triggerRef}
        className="icon-button"
        onClick={() => onOpenChange(!open)}
        title="上下文压缩"
        aria-haspopup="true"
        aria-expanded={open}
      >
        {compacting ? <LoaderCircle className="spin" size={18} /> : <Minimize2 size={18} />}
      </button>
      {open && (
        <div className="compact-menu">
          <div className="compact-menu-heading">
            <strong>上下文压缩</strong>
            <span>
              {compactedMessageCount > 0 ? `已压缩 ${compactedMessageCount} 条` : '未压缩'}
            </span>
          </div>

          <label className="compact-setting-label">自动触发</label>
          <div className="compact-mode" role="group" aria-label="自动压缩触发方式">
            <button
              className={settings.triggerMode === 'turns' ? 'active' : ''}
              onClick={() => onSettingsChange({ ...settings, triggerMode: 'turns' })}
            >
              按轮次
            </button>
            <button
              className={settings.triggerMode === 'tokens' ? 'active' : ''}
              onClick={() => onSettingsChange({ ...settings, triggerMode: 'tokens' })}
            >
              按 Token
            </button>
          </div>

          <label className="compact-threshold">
            <span>{settings.triggerMode === 'tokens' ? '估算 Token 阈值' : '轮次阈值'}</span>
            <span className="compact-number-field">
              <input
                type="number"
                min={settings.triggerMode === 'tokens' ? 1_000 : 2}
                max={settings.triggerMode === 'tokens' ? 200_000 : 100}
                step={settings.triggerMode === 'tokens' ? 1_000 : 1}
                value={
                  settings.triggerMode === 'tokens'
                    ? settings.tokenThreshold
                    : settings.turnThreshold
                }
                onChange={(event) => {
                  const value = event.target.valueAsNumber;
                  if (!Number.isSafeInteger(value)) return;
                  onSettingsChange({
                    ...settings,
                    [settings.triggerMode === 'tokens' ? 'tokenThreshold' : 'turnThreshold']: value,
                  });
                }}
              />
              <span>{settings.triggerMode === 'tokens' ? 'tokens' : '轮'}</span>
            </span>
          </label>

          <button
            className="compact-now"
            onClick={onCompact}
            disabled={disabled || compacting || messageCount === 0}
          >
            {compacting ? <LoaderCircle className="spin" size={16} /> : <Minimize2 size={16} />}
            <span>{compacting ? '正在压缩' : '立即压缩'}</span>
          </button>
        </div>
      )}
    </div>
  );
}
