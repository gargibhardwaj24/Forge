import { useId } from 'react';

// Three bars of metal, hot to cold, that read as an F. public/favicon.svg is the same drawing on a dark tile.
const BARS = [
  { d: 'M5.6 4.6h22l-2.5 5.8H5.6z', from: '#ffb873', to: 'var(--mark-hi)' },
  { d: 'M5.6 13.1h15.6l-2.5 5.8H5.6z', from: '#ee4d7b', to: '#ff9d5a' },
  { d: 'M5.6 21.6h8.8l-2.5 5.8H5.6z', from: '#84396b', to: '#c14a7a' },
];

export function Mark({ size = 26 }) {
  const id = useId().replace(/\W/g, '');
  return (
    <svg className="mark" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        {BARS.map((b, i) => (
          <linearGradient key={b.d} id={`${id}${i}`}>
            <stop stopColor={b.from} />
            <stop offset="1" style={{ stopColor: b.to }} />
          </linearGradient>
        ))}
      </defs>
      {BARS.map((b, i) => (
        <path key={b.d} d={b.d} fill={`url(#${id}${i})`} stroke={`url(#${id}${i})`} strokeWidth="1.3" strokeLinejoin="round" />
      ))}
    </svg>
  );
}

export default function Logo({ size }) {
  return (
    <span className="logo">
      <Mark size={size} />
      <span className="wordmark">Forge</span>
    </span>
  );
}
