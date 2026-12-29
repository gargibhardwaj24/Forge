import { useId } from 'react';
import { heatOf, metal } from '../lib/heat';
import { cls } from '../lib/util';

/** Progress as a bar of metal: how long is how far along, how hot is how recently it was worked on. */
export function HeatBar({ value, heat = 1, size = 'md' }) {
  const m = metal(heat);
  return (
    <div
      className={cls('hbar', size)}
      role="img"
      aria-label={`${value}% done`}
      style={{ '--lo': m.lo, '--hi': m.hi, '--h': heat }}
    >
      <i style={{ width: `${value}%` }} />
    </div>
  );
}

const POLISHED = { top: ['#fffafd', '#cbbacb'], front: ['#e6d9e6', '#8d7a90', '#c3b1c4', '#66546a'] };

/** One bar of metal. `polished` is a finished project; otherwise it glows by `heat`. */
export function Ingot({ heat = 0, polished, stamp, size = 96 }) {
  const id = useId().replace(/\W/g, '');
  const m = metal(heat);
  const top = polished ? POLISHED.top : [m.hi, m.mid];
  const front = polished ? POLISHED.front : [m.lo, m.deep];
  return (
    <svg
      className={cls('ingot', polished && 'polished')}
      viewBox="0 0 120 72"
      width={size}
      height={size * 0.6}
      style={{ '--lo': m.lo, '--h': polished ? 0 : heat }}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`${id}t`} x1="0" y1="0" x2="0.3" y2="1">
          {top.map((c, i) => (
            <stop key={c + i} offset={i / (top.length - 1)} stopColor={c} />
          ))}
        </linearGradient>
        <linearGradient id={`${id}f`} x1="0" y1="0" x2={polished ? 1 : 0.12} y2="1">
          {front.map((c, i) => (
            <stop key={c + i} offset={i / (front.length - 1)} stopColor={c} />
          ))}
        </linearGradient>
      </defs>
      <path d="M31 7h58l14 25H17z" fill={`url(#${id}t)`} stroke={`url(#${id}t)`} strokeWidth="4" strokeLinejoin="round" />
      <path d="M17 33h86l11 33H6z" fill={`url(#${id}f)`} stroke={`url(#${id}f)`} strokeWidth="4" strokeLinejoin="round" />
      <path className="rim" d="M16 32.5h88" />
      {stamp && (
        <text x="60" y="59" textAnchor="middle" className="ingot-stamp">
          {stamp}
        </text>
      )}
    </svg>
  );
}

/** A lump of ore, for an idea nobody has worked on yet. The shape comes from the project's id, so it never changes. */
export function Ore({ id = '', size = 96 }) {
  let s = [...id].reduce((n, c) => (Math.imul(n, 31) + c.charCodeAt(0)) >>> 0, 7);
  const rand = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const n = 8;
  const ring = Array.from({ length: n }, (_, i) => {
    const a = ((i + (rand() - 0.5) * 0.5) / n) * Math.PI * 2;
    const r = 0.8 + rand() * 0.2;
    return [60 + Math.cos(a) * 46 * r, 38 + Math.sin(a) * 31 * r];
  });
  const core = ring.map(([x, y]) => [60 + (x - 60) * 0.44 - 5, 38 + (y - 38) * 0.4 - 6]);
  const pt = (p) => p.map((v) => v.toFixed(1)).join(' ');
  const shade = ring.map(([x, y]) => Math.round(50 - (y - 38) * 1.1 - (x - 60) * 0.35 + rand() * 16));
  const vein = Math.floor(rand() * n);
  const at = (i) => (vein + i) % n;
  return (
    <svg className="ore" viewBox="0 0 120 76" width={size} height={size * 0.633} aria-hidden="true">
      {ring.map((p, i) => {
        const j = (i + 1) % n;
        return (
          <path key={i} d={`M${pt(p)}L${pt(ring[j])}L${pt(core[j])}L${pt(core[i])}Z`} style={{ '--s': `${Math.max(0, Math.min(100, shade[i]))}%` }} />
        );
      })}
      <path d={`M${core.map(pt).join('L')}Z`} style={{ '--s': '92%' }} />
      <path className="vein" d={`M${pt(ring[at(0)])}L${pt(core[at(0)])}L${pt(core[at(3)])}L${pt(ring[at(4)])}`} />
    </svg>
  );
}

/** The right thing for a project's stage: ore, a glowing bar, or finished metal. */
export function Piece({ p, size }) {
  if (p.status === 'idea') return <Ore id={p.id} size={size} />;
  if (p.status === 'shipped') return <Ingot polished stamp={p.name[0]} size={size} />;
  return <Ingot heat={p.status === 'archived' ? 0 : heatOf(p)} size={size} />;
}
