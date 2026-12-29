import { workDays } from './insights';

// Days since work → heat, 1 (today) to 0 (four months).
const COOLING = [[0, 1], [4, 0.74], [19, 0.42], [42, 0.2], [120, 0]];

// Heat → the dark and light end of a bar. Same colours as the logo.
const METAL = [
  [0, [62, 55, 66], [104, 95, 108]],
  [0.2, [92, 36, 70], [170, 60, 104]],
  [0.42, [198, 42, 96], [255, 124, 94]],
  [0.74, [255, 108, 72], [255, 180, 108]],
  [1, [255, 176, 104], [255, 236, 200]],
];

const span = (table, x) => {
  const i = Math.max(1, table.findIndex((s) => s[0] >= x));
  const [a, b] = [table[i - 1], table[i]];
  return [a, b, (x - a[0]) / (b[0] - a[0])];
};

export function heatAt(days) {
  if (days >= 120) return 0;
  const [a, b, t] = span(COOLING, Math.max(0, days));
  return a[1] + (b[1] - a[1]) * t;
}

export const heatOf = (p) => heatAt(workDays(p));

export const heatWord = (h) => (h > 0.85 ? 'Hot' : h > 0.68 ? 'Warm' : h > 0.3 ? 'Cooling' : 'Cold');

const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const rgb = (c) => `rgb(${c.join(' ')})`;

export function metal(h) {
  const [a, b, t] = span(METAL, Math.min(1, Math.max(0, h)));
  const lo = mix(a[1], b[1], t);
  const hi = mix(a[2], b[2], t);
  return { lo: rgb(lo), hi: rgb(hi), mid: rgb(mix(lo, hi, 0.5)), deep: rgb(mix(lo, [40, 14, 34], 0.45)) };
}
