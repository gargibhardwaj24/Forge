import { daysSince, withProgress } from './util';

/* Applies what the AI concluded from a repo. Whatever you set yourself wins until there are newer commits. */

export const STAGES = ['planned', 'building', 'shipped'];
const RANK = { idea: 0, planned: 1, building: 2, paused: 2, shipped: 3 };
const HOUR = 3600000;
const automatic = (e) => /^(gh|ai):/.test(e.id);

/** A repo is read once, then again when it has new pushes, at most hourly. */
export function readingDue(p) {
  const g = p.github;
  if (!g?.repo || g.missing || !g.pushedAt || p.status === 'archived') return false;
  if (!p.reading) return true;
  return p.reading.pushedAt !== g.pushedAt && Date.now() - new Date(p.reading.at).getTime() > HOUR;
}

/** What the reader needs to know about the project besides the repo. */
export const readerContext = (p) => ({
  name: p.name,
  description: (p.description || '').slice(0, 300),
  stage: p.status,
  notes: (p.notes || '').slice(0, 400),
  milestones: p.milestones.slice(0, 15).map(({ id, title, done }) => ({ id, title: title.slice(0, 100), done })),
  removedMilestones: (p.removedMilestones || []).slice(-10),
  previous: p.reading ? { progress: p.reading.progress, summary: p.reading.summary } : null,
});

const lastByHand = (p, types) => p.timeline.find((e) => types.includes(e.type) && !automatic(e))?.at || '';
const slug = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');

function mergeMilestones(p, found, at) {
  const byId = new Map(found.filter((m) => m.id).map((m) => [m.id, m]));
  const kept = p.milestones
    // Drop only the reader's own unfinished ideas that it no longer stands by.
    .filter((m) => !m.ai || m.done || byId.has(m.id))
    .map((m) => (!m.done && byId.get(m.id)?.done ? { ...m, done: true, doneAt: at } : m));
  const have = new Set([...kept.map((m) => slug(m.title)), ...(p.removedMilestones || []).map(slug)]);
  const added = [];
  for (const m of found) {
    const s = slug(m.title);
    if (m.id || !s || have.has(s)) continue;
    have.add(s);
    // Stable id, so the browser and the daily job adding the same one produce one entry.
    added.push({ id: `ai:${s}`, title: m.title, done: m.done, doneAt: m.done ? at : null, ai: true });
  }
  return [...kept, ...added];
}

export function applyReading(p, r, now) {
  if (p.status === 'archived' || p.github?.repo !== r.repo) return p;
  const newerThan = (at) => r.commitAt > at;
  const out = { ...p };
  const events = [];

  const moves = RANK[r.stage] > RANK[p.status] || (p.status === 'paused' && r.stage === 'building');
  const sure = r.stage !== 'shipped' || r.confidence === 'high';
  const wakes = p.status !== 'paused' || r.stage === 'shipped' || daysSince(r.commitAt) <= 14;
  if (moves && sure && wakes && newerThan(lastByHand(p, ['status', 'review']))) {
    out.status = r.stage;
    out.reviewedAt = now;
    out.snoozedUntil = null;
    if (r.stage === 'shipped') out.shippedAt = p.github.release?.date || r.commitAt;
    events.push({ id: `ai:status:${r.sha}`, at: now, type: 'status', text: r.stageReason, meta: { from: p.status, to: r.stage } });
  }

  if (r.focus && newerThan(lastByHand(p, ['focus']))) out.currentFocus = r.focus;
  if (newerThan(p.nextSetAt || '')) out.nextAction = r.nextAction;
  if (!p.description && r.description) out.description = r.description;
  out.milestones = mergeMilestones(p, r.milestones, r.commitAt);

  out.reading = {
    at: now,
    sha: r.sha,
    pushedAt: r.pushedAt,
    commits: r.commits,
    stage: r.stage,
    progress: r.progress,
    confidence: r.confidence,
    summary: r.summary,
    reasons: r.reasons,
  };
  // The reader has already weighed the release, so don't also ask about it.
  const s = p.github.suggestion;
  if (s?.kind === 'shipped') out.github = { ...p.github, suggestion: null, dismissed: s.key };

  const done = withProgress(out);
  if (Math.abs(done.progress - p.progress) >= 5 && out.status !== 'shipped')
    events.push({ id: `ai:progress:${r.sha}`, at: now, type: 'progress', text: '', meta: { from: p.progress, to: done.progress } });
  const ids = new Set(events.map((e) => e.id));
  return { ...done, timeline: [...events, ...p.timeline.filter((e) => !ids.has(e.id))] };
}
