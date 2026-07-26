import { ArrowUp, Bot, FileText, Pencil, Sparkles } from 'lucide-react';
import AppLogo from './AppLogo';

const suggestions = [
  { icon: Sparkles, label: '帮我制定一份本周学习计划', tone: 'green' },
  { icon: FileText, label: '把一段文字改得更简洁自然', tone: 'orange' },
  { icon: Bot, label: '解释一个复杂概念', tone: 'blue' },
  { icon: Pencil, label: '写一个 React 组件示例', tone: 'pink' },
];

export default function Welcome({ onSuggestion }) {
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
