import { Sparkles } from 'lucide-react';

export default function AppLogo({ small = false }) {
  return (
    <span className={`app-logo ${small ? 'small' : ''}`} aria-hidden="true">
      <Sparkles size={small ? 15 : 18} strokeWidth={2.1} />
    </span>
  );
}
