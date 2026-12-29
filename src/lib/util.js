export const DAY = 86400000;

export const uid = () =>
  typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36);

export const nowISO = () => new Date().toISOString();

export const daysSince = (iso) =>
  iso ? Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / DAY)) : null;

export const latest = (...isos) => isos.filter(Boolean).sort().at(-1);

export const cls = (...a) => a.filter(Boolean).join(' ');

/** Set by hand wins, then what the AI read from the repo, then milestones, then the slider. */
export function withProgress(p) {
  if (p.status === 'shipped') return p.progress === 100 ? p : { ...p, progress: 100 };
  if (p.manualProgress || (!p.reading && !p.milestones.length)) return p;
  const progress = p.reading
    ? p.reading.progress
    : Math.round((p.milestones.filter((m) => m.done).length / p.milestones.length) * 100);
  return progress === p.progress ? p : { ...p, progress };
}

export function relTime(iso) {
  if (!iso) return 'never';
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d === 1) return 'yesterday';
  if (d < 30) return `${d} days ago`;
  const mo = Math.floor(d / 30);
  if (mo < 12) return `${mo} mo ago`;
  return `${Math.floor(d / 365)}y ago`;
}

export function fmtDate(iso, withYear = false) {
  const d = new Date(iso);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(withYear || !sameYear ? { year: 'numeric' } : {}),
  });
}

export function linkMeta(url) {
  let host = '';
  try {
    host = new URL(url).hostname.replace(/^www\./, '');
  } catch {
    /* not a url */
  }
  if (host.endsWith('github.com')) return { kind: 'github', label: 'GitHub' };
  if (host.endsWith('figma.com')) return { kind: 'figma', label: 'Figma' };
  if (/vercel\.app|netlify\.app|pages\.dev|github\.io|onrender\.com/.test(host))
    return { kind: 'live', label: 'Live demo' };
  return { kind: 'web', label: host || url };
}

export function normalizeUrl(raw) {
  const t = raw.trim();
  if (!t) return '';
  return /^https?:\/\//i.test(t) ? t : `https://${t}`;
}
