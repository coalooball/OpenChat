import { useEffect, useRef } from 'react';
import { List, X } from 'lucide-react';

function OutlineItems({ questions, activeQuestionId, activeItemRef, onJump }) {
  return questions.map((question) => (
    <button
      key={question.id}
      ref={question.id === activeQuestionId ? activeItemRef : null}
      className={`outline-item ${question.id === activeQuestionId ? 'active' : ''}`}
      onClick={() => onJump(question.id)}
      title={question.content}
      aria-current={question.id === activeQuestionId ? 'location' : undefined}
    >
      <span className="outline-marker" aria-hidden="true" />
      <span className="outline-copy">{question.content}</span>
    </button>
  ));
}

export default function ConversationOutline({
  questions,
  activeQuestionId,
  open,
  onToggle,
  onJump,
}) {
  const listRef = useRef(null);
  const activeItemRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;

    const closeOnEscape = (event) => {
      if (event.key === 'Escape') onToggle(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [open, onToggle]);

  useEffect(() => {
    const list = listRef.current;
    const activeItem = activeItemRef.current;
    if (!list || !activeItem) return;

    const animationFrame = window.requestAnimationFrame(() => {
      const listRect = list.getBoundingClientRect();
      const itemRect = activeItem.getBoundingClientRect();
      if (itemRect.top < listRect.top) {
        list.scrollBy({ top: itemRect.top - listRect.top - 6 });
      } else if (itemRect.bottom > listRect.bottom) {
        list.scrollBy({ top: itemRect.bottom - listRect.bottom + 6 });
      }
    });

    return () => window.cancelAnimationFrame(animationFrame);
  }, [activeQuestionId, open]);

  if (questions.length < 2) return null;

  return (
    <>
      <button
        className={`outline-backdrop ${open ? 'visible' : ''}`}
        onClick={() => onToggle(false)}
        aria-label="关闭问题目录"
      />
      <button
        className="outline-toggle"
        onClick={() => onToggle(!open)}
        title="打开问题目录"
        aria-label={`打开问题目录，共 ${questions.length} 个问题`}
        aria-expanded={open}
      >
        <List size={18} />
      </button>
      <aside className={`conversation-outline ${open ? 'open' : ''}`} aria-label="当前会话问题目录">
        <div className="outline-heading">
          <div>
            <strong>本次对话</strong>
            <span>{questions.length} 个问题</span>
          </div>
          <button className="outline-close" onClick={() => onToggle(false)} title="关闭问题目录">
            <X size={16} />
          </button>
        </div>
        <nav ref={listRef} className="outline-list" aria-label="跳转到历史问题">
          <OutlineItems
            questions={questions}
            activeQuestionId={activeQuestionId}
            activeItemRef={activeItemRef}
            onJump={onJump}
          />
        </nav>
      </aside>
    </>
  );
}
