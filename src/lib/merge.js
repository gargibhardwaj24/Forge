import { withProgress } from './util';

/** JSON with sorted keys: Postgres jsonb doesn't keep key order. */
export function stable(v) {
  if (Array.isArray(v)) return `[${v.map((x) => stable(x ?? null)).join(',')}]`;
  if (v && typeof v === 'object')
    return `{${Object.keys(v)
      .filter((k) => v[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable(v[k])}`)
      .join(',')}}`;
  return JSON.stringify(v ?? null);
}
export const same = (a, b) => a === b || stable(a) === stable(b);

/** Three-way merge of lists whose items have ids: keeps both sides' additions and honours removals. */
function mergeById(base = [], local = [], remote = [], pick = (l) => l) {
  const b = new Map(base.map((x) => [x.id, x]));
  const l = new Map(local.map((x) => [x.id, x]));
  const r = new Map(remote.map((x) => [x.id, x]));
  const out = [];
  for (const id of new Set([...l.keys(), ...r.keys()])) {
    const [bi, li, ri] = [b.get(id), l.get(id), r.get(id)];
    if (li && ri) out.push(same(li, bi) ? ri : same(ri, bi) ? li : pick(li, ri));
    else if (!bi) out.push(li || ri);
  }
  return out;
}

function joinCommits(a, b) {
  const shas = [...new Set([...a.meta.shas, ...b.meta.shas])];
  const commits = [...new Map([...a.meta.commits, ...b.meta.commits].map((c) => [c.sha, c])).values()].slice(0, 8);
  return { ...a, at: a.at > b.at ? a.at : b.at, meta: { ...a.meta, shas, commits, count: shas.length } };
}

function mergeTimeline(base, local, remote) {
  const merged = mergeById(base, local, remote, (l, r) => (l.type === 'commits' ? joinCommits(l, r) : l));
  const days = new Map();
  const out = [];
  for (const e of merged) {
    const k = e.type === 'commits' ? `${e.meta.repo}:${e.meta.day}` : null;
    if (k && days.has(k)) out[days.get(k)] = joinCommits(out[days.get(k)], e);
    else {
      if (k) days.set(k, out.length);
      out.push(e);
    }
  }
  return out.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}

const later = (a, b) => ((a || '') > (b || '') ? a : b);

/** Merge a project edited in two places since `base`. Untouched fields follow the other side; true ties keep `local`. */
export function merge3(base, local, remote) {
  const b = base || {};
  const out = {};
  for (const k of new Set([...Object.keys(remote), ...Object.keys(local)])) {
    const [bv, lv, rv] = [b[k], local[k], remote[k]];
    if (same(lv, rv)) out[k] = lv;
    else if (base && same(lv, bv)) out[k] = rv;
    else if (base && same(rv, bv)) out[k] = lv;
    else if (k === 'timeline') out[k] = mergeTimeline(bv, lv, rv);
    else if (k === 'milestones' || k === 'links') out[k] = mergeById(bv, lv, rv);
    else if (k === 'lastWorkedAt' || k === 'reviewedAt' || k === 'nextSetAt') out[k] = later(lv, rv);
    else if (k === 'reading' && lv && rv) out[k] = lv.at >= rv.at ? lv : rv;
    else if (k === 'github' && lv?.repo && lv.repo === rv?.repo) {
      const [fresh, old] = (lv.syncedAt || '') >= (rv.syncedAt || '') ? [lv, rv] : [rv, lv];
      out[k] = { ...fresh, dismissed: fresh.dismissed || old.dismissed || null };
      if (out[k].suggestion && out[k].suggestion.key === out[k].dismissed) out[k].suggestion = null;
    } else out[k] = lv === undefined ? rv : lv;
    if (out[k] === undefined) delete out[k];
  }
  return withProgress(out);
}
