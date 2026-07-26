import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, Clipboard, RotateCcw } from 'lucide-react';
import AppLogo from './AppLogo';

export default function Message({ message, isLast, generating, onRegenerate }) {
  const [copied, setCopied] = useState(false);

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
