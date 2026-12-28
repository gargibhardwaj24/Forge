import { Figma, Github, Globe, Radio } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { STATUS } from '../lib/constants';
import { cls, linkMeta } from '../lib/util';

export function StatusTag({ status }) {
  const s = STATUS[status];
  return (
    <span className={`tag tone-${s.tone}`}>
      <i />
      {s.label}
    </span>
  );
}

export function Progress({ value, thin }) {
  return (
    <div className={cls('progress', thin && 'thin')} aria-label={`${value}% done`}>
      <div style={{ width: `${value}%` }} />
    </div>
  );
}

export function AutoTextarea({ value, onChange, className, minRows = 1, ...rest }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return (
    <textarea
      ref={ref}
      rows={minRows}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={cls('autotext', className)}
      {...rest}
    />
  );
}

/** Text that looks like text until you click it. Commits on blur / Enter, Escape reverts. */
export function Inline({ value, onCommit, placeholder, className, multiline, focusKey, allowEmpty = true }) {
  const [v, setV] = useState(value);
  const ref = useRef(null);
  useEffect(() => setV(value), [value]);
  useEffect(() => {
    if (focusKey) ref.current?.focus();
  }, [focusKey]);

  const commit = () => {
    const t = v.trim();
    if (!t && !allowEmpty) return setV(value);
    if (t !== value) onCommit(t);
  };
  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      setV(value);
      e.currentTarget.blur();
    }
    if (e.key === 'Enter' && (!multiline || e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      e.currentTarget.blur();
    }
  };
  const common = { placeholder, onBlur: commit, onKeyDown, className: cls('inline', className) };
  return multiline ? (
    <AutoTextarea value={v} onChange={setV} {...common} />
  ) : (
    <input ref={ref} value={v} onChange={(e) => setV(e.target.value)} {...common} />
  );
}

export function LinkIcon({ url, size = 15 }) {
  const { kind } = linkMeta(url);
  const I = kind === 'github' ? Github : kind === 'figma' ? Figma : kind === 'live' ? Radio : Globe;
  return <I size={size} strokeWidth={1.75} />;
}

export function Empty({ title, children }) {
  return (
    <div className="empty">
      <p className="empty-title">{title}</p>
      {children && <p className="muted">{children}</p>}
    </div>
  );
}
