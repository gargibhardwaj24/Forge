/*
 * Drafts "Working on" and "Next action" from what is already known, so you confirm instead of typing.
 * Plain rules, no AI service: commits say what you did, milestones and issues say what is left.
 */

const NOISE =
  /^(merge\b|revert\b|bump\b|wip\b|initial commit|first commit|update readme|fix typo|typo\b|v?\d+\.\d+|chore(\(.+?\))?!?:|ci(\(.+?\))?!?:|style(\(.+?\))?!?:|build(\(.+?\))?!?:|update$|updates$|changes$|fix$|\.+$)/i;

/** "feat(auth): add refresh tokens (#12)" → "auth: add refresh tokens" */
export function cleanCommit(message) {
  const m = /^(\w+)(?:\(([^)]+)\))?!?:\s*(.+)$/.exec(message);
  const known = m && /^(feat|fix|refactor|perf|test|docs|chore|ci|style|build)$/i.test(m[1]);
  const body = (known ? m[3] : message).replace(/\s*\(#\d+\)\s*$/, '').trim();
  return known && m[2] ? `${m[2]}: ${body}` : body;
}

/** The most recent commit that actually says something. */
export function focusFrom(commits, branch) {
  const c = commits.find((x) => x.message.length > 4 && !NOISE.test(x.message));
  if (c) return cleanCommit(c.message);
  if (!branch) return '';
  return branch.replace(/^(feat|feature|fix|bugfix|chore|dev)[/-]/i, '').replace(/[-_/]+/g, ' ').trim();
}

const focusSetAt = (p) => p.timeline.find((e) => e.type === 'focus')?.at || '';

/** What the commits say you are on, if that is newer than what you wrote yourself. */
export function focusDraft(p) {
  const text = p.github?.focusDraft;
  if (!text || text === p.currentFocus || text === p.dismissedDrafts?.focus) return null;
  if (p.currentFocus && focusSetAt(p) >= (p.github.latestCommit?.date || '')) return null;
  return { text, why: p.github.branch ? `from your commits on ${p.github.branch}` : 'from your commits' };
}

/** The likeliest next step: the first open milestone, else the newest open issue. */
export function nextDraft(p) {
  if (p.nextAction || ['shipped', 'archived'].includes(p.status)) return null;
  const options = [];
  const m = p.milestones.find((x) => !x.done);
  if (m) options.push({ text: m.title, why: 'your next open milestone' });
  for (const i of p.github?.issues || [])
    options.push({ text: `${i.title} (#${i.number})`, why: 'an open issue on GitHub' });
  return options.find((o) => o.text !== p.dismissedDrafts?.next) || null;
}
