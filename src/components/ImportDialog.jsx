import { useEffect, useRef, useState } from 'react';
import { Download, Link2, LoaderCircle, X } from 'lucide-react';

export default function ImportDialog({ open, onClose, onImport }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [importing, setImporting] = useState(false);
  const inputRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    setUrl('');
    setError('');
    setImporting(false);
    const animationFrame = window.requestAnimationFrame(() => inputRef.current?.focus());
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      window.cancelAnimationFrame(animationFrame);
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [open, onClose]);

  if (!open) return null;

  const submit = async (event) => {
    event.preventDefault();
    if (!url.trim() || importing) return;
    setError('');
    setImporting(true);
    try {
      await onImport(url.trim());
      onClose();
    } catch (nextError) {
      setError(nextError.message || '导入失败，请稍后重试。');
      setImporting(false);
    }
  };

  return (
    <div
      className="import-layer"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !importing) onClose();
      }}
    >
      <section
        className="import-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-dialog-title"
      >
        <header className="import-dialog-header">
          <div>
            <span className="import-dialog-icon" aria-hidden="true">
              <Link2 size={18} />
            </span>
            <h2 id="import-dialog-title">导入 ChatGPT 对话</h2>
          </div>
          <button
            className="import-dialog-close"
            onClick={onClose}
            disabled={importing}
            title="关闭"
          >
            <X size={18} />
          </button>
        </header>

        <form className="import-form" onSubmit={submit}>
          <label htmlFor="chatgpt-share-url">分享链接</label>
          <div className="import-url-field">
            <Link2 size={17} aria-hidden="true" />
            <input
              ref={inputRef}
              id="chatgpt-share-url"
              type="url"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              placeholder="https://chatgpt.com/share/..."
              autoComplete="off"
              spellCheck="false"
              disabled={importing}
              required
            />
          </div>
          <p className={`import-error ${error ? 'visible' : ''}`} role="alert">
            {error || '仅支持公开分享链接'}
          </p>
          <div className="import-actions">
            <button
              type="button"
              className="secondary-button"
              onClick={onClose}
              disabled={importing}
            >
              取消
            </button>
            <button type="submit" className="import-submit" disabled={!url.trim() || importing}>
              {importing ? (
                <LoaderCircle className="import-spinner" size={17} />
              ) : (
                <Download size={17} />
              )}
              <span>{importing ? '正在导入' : '导入'}</span>
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
