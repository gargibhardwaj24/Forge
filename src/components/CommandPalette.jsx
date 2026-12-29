import { useEffect, useMemo, useRef, useState } from 'react';
import { STATUS } from '../lib/constants';
import { navigate } from '../lib/router';
import { useStore } from '../store';
import { getTheme, toggleTheme } from '../lib/theme';
import { cls } from '../lib/util';

const PAGES = [
  ['Home', '/'],
  ['Ideas', '/ideas'],
  ['Ongoing', '/ongoing'],
  ['Built', '/built'],
  ['Archive', '/archive'],
  ['Review neglected projects', '/review'],
];

export default function CommandPalette({ open, onClose }) {
  const { projects, add } = useStore();
  const [q, setQ] = useState('');
  const [i, setI] = useState(0);
  const inputRef = useRef(null);

  useEffect(() => {
    if (open) {
      setQ('');
      setI(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  const items = useMemo(() => {
    const ql = q.trim().toLowerCase();
    const out = [];
    if (ql)
      out.push({
        key: 'new',
        label: (
          <>
            Capture idea <em>“{q.trim()}”</em>
          </>
        ),
        hint: 'new',
        run: () => navigate(`/p/${add({ name: q.trim() }).id}`),
      });
    projects
      .filter((p) => !ql || p.name.toLowerCase().includes(ql) || p.stack.some((s) => s.toLowerCase().includes(ql)))
      .slice(0, 8)
      .forEach((p) =>
        out.push({ key: p.id, label: p.name, hint: STATUS[p.status].label, run: () => navigate(`/p/${p.id}`) }),
      );
    PAGES.filter(([l]) => !ql || l.toLowerCase().includes(ql)).forEach(([l, to]) =>
      out.push({ key: to, label: `Go to ${l}`, hint: 'page', run: () => navigate(to) }),
    );
    const other = `Switch to ${getTheme() === 'light' ? 'dark' : 'light'} theme`;
    if (!ql || other.toLowerCase().includes(ql)) out.push({ key: 'theme', label: other, hint: 'theme', run: toggleTheme });
    return out;
    // `open` so the theme label is right each time it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, projects, add, open]);

  if (!open) return null;

  const run = (item) => {
    item.run();
    onClose();
  };

  return (
    <div className="palette-wrap" onMouseDown={onClose}>
      <div className="palette" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Command palette">
        <input
          ref={inputRef}
          value={q}
          placeholder="Find a project, or type a new idea…"
          onChange={(e) => {
            setQ(e.target.value);
            setI(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose();
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setI((x) => Math.min(x + 1, items.length - 1));
            }
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              setI((x) => Math.max(x - 1, 0));
            }
            if (e.key === 'Enter' && items[i]) run(items[i]);
          }}
        />
        <ul>
          {items.map((it, idx) => (
            <li key={it.key}>
              <button className={cls(idx === i && 'sel')} onMouseEnter={() => setI(idx)} onClick={() => run(it)}>
                <span>{it.label}</span>
                <span className="mono muted">{it.hint}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
