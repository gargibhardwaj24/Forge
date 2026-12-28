import { CornerDownLeft } from 'lucide-react';
import { useState } from 'react';
import { navigate } from '../lib/router';
import { useStore, useToast } from '../store';

/** The one-line idea catcher. Enter saves, Shift+Enter saves and opens. */
export default function Capture({ placeholder = 'Got an idea? Type it and hit enter…', autoFocus }) {
  const { add } = useStore();
  const toast = useToast();
  const [v, setV] = useState('');

  const submit = (open) => {
    const name = v.trim();
    if (!name) return;
    const p = add({ name });
    setV('');
    if (open) navigate(`/p/${p.id}`);
    else toast('Idea saved to the vault', { label: 'Open', run: () => navigate(`/p/${p.id}`) });
  };

  return (
    <form
      className="capture"
      onSubmit={(e) => {
        e.preventDefault();
        submit(false);
      }}
    >
      <span className="capture-plus">+</span>
      <input
        value={v}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && e.shiftKey) {
            e.preventDefault();
            submit(true);
          }
        }}
        placeholder={placeholder}
        autoFocus={autoFocus}
        aria-label="Capture an idea"
      />
      {v.trim() && (
        <span className="capture-hint mono">
          <CornerDownLeft size={12} /> save · ⇧↵ open
        </span>
      )}
    </form>
  );
}
