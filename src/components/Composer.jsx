import { useEffect, useRef, useState } from 'react';
import { ArrowUp, FileText, Mic, Paperclip, Square, X } from 'lucide-react';

export default function Composer({
  onSend,
  onStop,
  generating,
  contextNotice,
  onDismissContextNotice,
  resetKey,
}) {
  const textareaRef = useRef(null);
  const fileRef = useRef(null);
  const [value, setValue] = useState('');
  const [attachment, setAttachment] = useState(null);
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef(null);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = '0px';
    textarea.style.height = `${Math.min(textarea.scrollHeight, 180)}px`;
  }, [value]);

  useEffect(() => {
    setValue('');
    setAttachment(null);
  }, [resetKey]);

  const submit = () => {
    if (!value.trim() || generating) return;
    onSend(value.trim());
    setValue('');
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
      setValue((current) => (current ? `${current} ${transcript}` : transcript));
    };
    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;
    setListening(true);
    recognition.start();
  };

  return (
    <div className="composer-area">
      {contextNotice && (
        <div className="context-notice" role="status">
          <span>{contextNotice}</span>
          <button onClick={onDismissContextNotice} title="关闭提示" aria-label="关闭提示">
            <X size={14} />
          </button>
        </div>
      )}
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
          onChange={(event) => setValue(event.target.value)}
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
