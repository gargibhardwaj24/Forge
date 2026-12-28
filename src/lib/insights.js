import { ACTIVE, NEGLECT_DAYS, STALE_DAYS } from './constants';
import { focusDraft } from './drafts';
import { daysSince, latest } from './util';

/** Days since the project was last touched in any meaningful way (work, review, status change). */
export const idleDays = (p) => daysSince(latest(p.lastWorkedAt, p.reviewedAt, p.createdAt));

/** Days since real work was logged (falls back to creation). */
export const workDays = (p) => daysSince(p.lastWorkedAt || p.createdAt);

const snoozed = (p) => p.snoozedUntil && new Date(p.snoozedUntil).getTime() > Date.now();

/** Active projects drifting away: 7–29 idle days. */
export function getNudges(projects) {
  return projects
    .filter((p) => ACTIVE.includes(p.status) && !snoozed(p))
    .filter((p) => {
      const d = idleDays(p);
      return d >= STALE_DAYS && d < NEGLECT_DAYS;
    })
    .sort((a, b) => idleDays(b) - idleDays(a));
}

/** Anything in flight (incl. paused) untouched for 30+ days. */
export function getNeglected(projects) {
  return projects
    .filter((p) => ['planned', 'building', 'paused'].includes(p.status))
    .filter((p) => idleDays(p) >= NEGLECT_DAYS)
    .sort((a, b) => idleDays(b) - idleDays(a));
}

/** What you were doing last time — the thread to pick back up. */
export function lastContext(p) {
  // Commits newer than what you last wrote down are the better memory.
  const draft = focusDraft(p);
  if (draft) return draft.text;
  if (p.currentFocus) return p.currentFocus;
  const e = p.timeline.find((x) => x.type === 'log' || x.type === 'commits');
  if (!e) return '';
  return e.type === 'log' ? e.text : `“${e.meta.commits[0]?.message}”`;
}

/** Pending GitHub-based stage suggestions (release → shipped, archived repo → archive). */
export const getSuggestions = (projects) => projects.filter((p) => p.github?.suggestion);

export function activity(projects, limit = 10) {
  return projects
    .flatMap((p) => p.timeline.map((e) => ({ ...e, project: p })))
    .sort((a, b) => (a.at < b.at ? 1 : -1))
    .slice(0, limit);
}

export const byLastWorked = (a, b) =>
  (latest(b.lastWorkedAt, b.createdAt) || '').localeCompare(latest(a.lastWorkedAt, a.createdAt) || '');
