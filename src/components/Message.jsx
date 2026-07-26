import { memo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, ChevronLeft, ChevronRight, Clipboard, RotateCcw } from 'lucide-react';
import AppLogo from './AppLogo';

const markdownPlugins = [remarkGfm];

function Message({ message, generating, interactionDisabled, onRegenerate, onVariantChange }) {
  const [copied, setCopied] = useState(false);
  const variants = message.variants ?? [];
  const variantIndex = variants.findIndex((variant) => variant.id === message.activeVariantId);

  const copy = async () => {
    await navigator.clipboard.writeText(message.content);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  };

  if (message.role === 'user') {
    return (
      <article id={`message-${message.id}`} className="message-row user-message">
        <div className="user-bubble">{message.content}</div>
      </article>
    );
  }

  return (
    <article id={`message-${message.id}`} className="message-row assistant-message">
      <AppLogo small />
      <div className="assistant-content">
        {message.content ? (
          <ReactMarkdown remarkPlugins={markdownPlugins}>{message.content}</ReactMarkdown>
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
            <button
              disabled={interactionDisabled}
              onClick={() => onRegenerate(message.id)}
              title="重新生成"
              aria-label="重新生成回答"
            >
              <RotateCcw size={15} />
            </button>
            {variants.length > 1 && (
              <div className="response-pagination" aria-label="回答版本">
                <button
                  disabled={interactionDisabled || variantIndex <= 0}
                  onClick={() => onVariantChange(message.id, variants[variantIndex - 1].id)}
                  title="上一个回答"
                  aria-label="上一个回答"
                >
                  <ChevronLeft size={16} />
                </button>
                <span>
                  {variantIndex + 1} / {variants.length}
                </span>
                <button
                  disabled={interactionDisabled || variantIndex >= variants.length - 1}
                  onClick={() => onVariantChange(message.id, variants[variantIndex + 1].id)}
                  title="下一个回答"
                  aria-label="下一个回答"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

export default memo(Message);
