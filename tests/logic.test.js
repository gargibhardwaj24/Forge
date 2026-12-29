import { describe, expect, it } from 'vitest';
import { buildDigest } from '../server/digest';
import { applyChanges, syncOnce } from '../src/lib/cloudsync';
import { cleanCommit, focusDraft, focusFrom, nextDraft } from '../src/lib/drafts';
import { adoptsSignIn, applyGitHub } from '../src/lib/github';
import { heatAt, metal } from '../src/lib/heat';
import { lastContext } from '../src/lib/insights';
import { merge3 } from '../src/lib/merge';
import { fit, redact } from '../src/lib/evidence';
import { applyReading, nextReading, readingDue, readingDueAt } from '../src/lib/reading';
import { isUntouchedSample, seed } from '../src/lib/seed';
import { nowISO, withProgress } from '../src/lib/util';
import { ago, commit, project, repo } from './helpers';

const ms = (id, done) => ({ id, title: id, done, doneAt: null });

describe('signing in with GitHub', () => {
  it('sets up the connection, but never replaces another username or your own token', () => {
    expect(adoptsSignIn('Octo', {}, null)).toBe(true);
    expect(adoptsSignIn('Octo', { username: 'octo', token: '' }, 'octo')).toBe(true);
    expect(adoptsSignIn('Octo', { username: 'octo', token: 'old', via: 'signin' }, 'octo')).toBe(true);
    expect(adoptsSignIn('Octo', { username: 'octo', token: 'mine', via: 'token' }, 'octo')).toBe(false);
    expect(adoptsSignIn('Octo', { username: 'octo', token: 'mine' }, 'octo')).toBe(false); // saved before `via` existed
    expect(adoptsSignIn('Octo', { username: 'work-account' }, null)).toBe(false);
    expect(adoptsSignIn('Octo', {}, 'work-account')).toBe(false);
  });
});

describe('progress', () => {
  it('follows milestones, unless set by hand, shipped, or without milestones', () => {
    const milestones = [ms('a', true), ms('b', false), ms('c', false)];
    expect(withProgress(project({ milestones })).progress).toBe(33);
    expect(withProgress(project({ milestones, manualProgress: true, progress: 80 })).progress).toBe(80);
    expect(withProgress(project({ milestones, status: 'shipped' })).progress).toBe(100);
    expect(withProgress(project({ progress: 45 })).progress).toBe(45);
  });
});

describe('drafts', () => {
  it('reads commits, skipping noise', () => {
    expect(cleanCommit('feat(auth): add refresh tokens (#12)')).toBe('auth: add refresh tokens');
    expect(cleanCommit('Note: keep this')).toBe('Note: keep this');
    const m = (message) => ({ message });
    expect(focusFrom([m('wip'), m('Merge branch x'), m('chore: bump'), m('fix: crash on login')])).toBe('crash on login');
    expect(focusFrom([m('wip')], 'feature/auth-refresh')).toBe('auth refresh');
  });
  it('only overrides your own words when commits are newer', () => {
    const github = { repo: 'me/x', focusDraft: 'new thing', latestCommit: { date: ago(2) } };
    const focus = (d) => [{ id: 'f', type: 'focus', at: ago(d), text: 'old thing' }];
    expect(focusDraft(project({ github, currentFocus: 'old thing', timeline: focus(1) }))).toBeNull();
    const p = project({ github, currentFocus: 'old thing', timeline: focus(5) });
    expect(focusDraft(p).text).toBe('new thing');
    expect(lastContext(p)).toBe('new thing');
    expect(focusDraft({ ...p, dismissedDrafts: { focus: 'new thing' } })).toBeNull();
  });
  it('suggests the next milestone, then an issue', () => {
    const p = project({ milestones: [ms('a', true), ms('Auth', false)], github: { issues: [{ number: 4, title: 'Crash' }] } });
    expect(nextDraft(p).text).toBe('Auth');
    expect(nextDraft({ ...p, dismissedDrafts: { next: 'Auth' } }).text).toBe('Crash (#4)');
    expect(nextDraft({ ...p, nextAction: 'x' })).toBeNull();
  });
});

describe('GitHub', () => {
  const apply = (p, commits, tz) => applyGitHub(p, { repo, commits, release: null }, nowISO(), tz);
  it('restarts an idea with fresh commits, but respects a later pause', () => {
    expect(apply(project({ status: 'idea' }), [commit('a', 1, 'x')]).status).toBe('building');
    expect(apply(project({ status: 'paused', reviewedAt: ago(0.5) }), [commit('a', 1, 'x')]).status).toBe('paused');
    expect(apply(project({ status: 'paused', reviewedAt: ago(3) }), [commit('a', 1, 'x')]).status).toBe('building');
  });
  it('groups by the user’s calendar day, not the server’s', () => {
    const c = { ...commit('a', 0, 'x'), date: '2026-12-01T20:00:00Z' };
    expect(apply(project(), [c], 'Asia/Kolkata').timeline.find((e) => e.type === 'commits').meta.day).toBe('2026-12-02');
  });
  it('found by both browser and server, commits appear once', () => {
    const base = project();
    const merged = merge3(base, apply(base, [commit('a', 1, 'x')], 'UTC'), apply(base, [commit('a', 1, 'x')], 'UTC'));
    const days = merged.timeline.filter((e) => e.type === 'commits');
    expect(days).toHaveLength(1);
    expect(days[0].meta.count).toBe(1);
  });
});

function memoryRemote() {
  const rows = new Map();
  return {
    rows,
    list: async () => [...rows.values()].map((r) => JSON.parse(JSON.stringify(r))),
    insert: async (id, data) => (rows.has(id) ? null : (rows.set(id, { id, data, rev: 1, deleted: false }), 1)),
    update: async (id, rev, patch) => {
      const r = rows.get(id);
      if (r?.rev !== rev) return null;
      rows.set(id, { ...r, ...patch, rev: rev + 1 });
      return rev + 1;
    },
  };
}
function device(remote) {
  const d = { projects: [], base: {} };
  d.sync = async (during) => {
    const p = syncOnce({ projects: d.projects, base: d.base, remote });
    during?.();
    const r = await p;
    d.projects = applyChanges(d.projects, r.changes);
    d.base = r.base;
  };
  d.edit = (patch) => (d.projects = d.projects.map((p) => ({ ...p, ...patch })));
  return d;
}

describe('sync between two devices', () => {
  const pair = async () => {
    const remote = memoryRemote();
    const [a, b] = [device(remote), device(remote)];
    a.projects = [project()];
    await a.sync();
    await b.sync();
    return { a, b, remote };
  };
  it('keeps edits to different fields from both', async () => {
    const { a, b } = await pair();
    a.edit({ notes: 'from a' });
    b.edit({ nextAction: 'from b', timeline: [{ id: 'e1', at: ago(0), type: 'log', text: 'b' }, ...b.projects[0].timeline] });
    await a.sync();
    await b.sync();
    await a.sync();
    for (const d of [a, b]) expect(d.projects[0]).toMatchObject({ notes: 'from a', nextAction: 'from b' });
    expect(a.projects[0].timeline).toHaveLength(2);
  });
  it('spreads deletes, keeps something edited after it was deleted elsewhere', async () => {
    const one = await pair();
    one.a.projects = [];
    await one.a.sync();
    await one.b.sync();
    expect(one.b.projects).toEqual([]);
    const two = await pair();
    two.a.projects = [];
    await two.a.sync();
    two.b.edit({ notes: 'still working on it' });
    await two.b.sync();
    await two.a.sync();
    expect(two.a.projects[0].notes).toBe('still working on it');
  });
  it('a wiped browser restores instead of deleting', async () => {
    const { a, remote } = await pair();
    a.projects = [];
    a.base = {};
    await a.sync();
    expect(a.projects).toHaveLength(1);
    expect(remote.rows.get('p1').deleted).toBe(false);
  });
  it('does not lose typing that happens mid-sync', async () => {
    const { a, b } = await pair();
    b.edit({ description: 'remote' });
    await b.sync();
    await a.sync(() => a.edit({ notes: 'typed mid-sync' }));
    expect(a.projects[0]).toMatchObject({ description: 'remote', notes: 'typed mid-sync' });
    await a.sync();
    await b.sync();
    expect(b.projects[0].notes).toBe('typed mid-sync');
  });
  it('retries when someone writes in between, and settles', async () => {
    const { a, b, remote } = await pair();
    a.edit({ notes: 'a' });
    b.edit({ description: 'b' });
    await Promise.all([a.sync(), b.sync()]);
    await a.sync();
    expect(a.projects[0]).toMatchObject({ notes: 'a', description: 'b' });
    await b.sync();
    const rev = remote.rows.get('p1').rev;
    await a.sync();
    await b.sync();
    expect(remote.rows.get('p1').rev).toBe(rev);
  });
});

it('recognises samples until they are edited', () => {
  const s = seed().map(withProgress);
  expect(s.every(isUntouchedSample)).toBe(true);
  expect(isUntouchedSample({ ...s[0], notes: 'mine' })).toBe(false);
});

describe('weekly email', () => {
  it('says nothing when nothing needs you', () => {
    expect(buildDigest([project({ lastWorkedAt: ago(1) }), project({ status: 'shipped' })], 'https://x.app')).toBeNull();
  });
  it('names the project, the thread and the next step, safely', () => {
    const d = buildDigest([project({ currentFocus: '<b>auth</b>', nextAction: 'refresh endpoint' })], 'https://x.app/');
    expect(d.subject).toBe('Spyder has been quiet for 10 days');
    expect(d.text).toContain('Next: refresh endpoint');
    expect(d.text).toContain('https://x.app/#/p/p1?do=paused');
    expect(d.html).not.toContain('<b>auth');
  });
});

describe('AI reading applied', () => {
  const github = { repo: 'me/x', pushedAt: 'v2' };
  const r = (o) => ({ repo: 'me/x', pushedAt: 'v2', sha: 'abc', commitAt: ago(1), commits: 9, stage: 'building', stageReason: 'code exists', progress: 60, confidence: 'medium', description: 'd', focus: 'login', nextAction: 'ship it', summary: 's', reasons: [], milestones: [], ...o });
  const go = (p, o) => applyReading(project({ github, ...p }), r(o), nowISO());
  const byHand = (type, d, meta) => ({ id: 'x', at: ago(d), type, text: 'mine', meta });

  it('fills everything in by itself and logs why', () => {
    const p = go({ status: 'idea' });
    expect(p).toMatchObject({ status: 'building', progress: 60, currentFocus: 'login', nextAction: 'ship it' });
    expect(p.timeline.find((e) => e.type === 'status')).toMatchObject({ text: 'code exists', meta: { to: 'building' } });
  });
  it('ships only when sure, and never moves a stage backwards', () => {
    expect(go({}, { stage: 'shipped' }).status).toBe('building');
    expect(go({}, { stage: 'shipped', confidence: 'high' })).toMatchObject({ status: 'shipped', progress: 100 });
    expect(go({ status: 'shipped' }, { stage: 'building' }).status).toBe('shipped');
  });
  it('leaves your own changes alone until there are newer commits', () => {
    const mine = { status: 'planned', currentFocus: 'mine', nextAction: 'mine', nextSetAt: ago(0.5), timeline: [byHand('status', 0.5, { from: 'building', to: 'planned' }), byHand('focus', 0.5)] };
    expect(go(mine)).toMatchObject({ status: 'planned', currentFocus: 'mine', nextAction: 'mine' });
    expect(go(mine, { commitAt: ago(0.1) })).toMatchObject({ status: 'building', currentFocus: 'login', nextAction: 'ship it' });
    expect(go({ manualProgress: true, progress: 20 }).progress).toBe(20);
    expect(go({ status: 'archived' }).status).toBe('archived');
  });
  it('does not wake a project paused long ago', () => {
    expect(go({ status: 'paused' }, { commitAt: ago(90) }).status).toBe('paused');
  });
  it('ticks and adds milestones without duplicating or resurrecting them', () => {
    const p = go(
      { milestones: [ms('a', false), ms('b', true), { ...ms('old', false), ai: true }], removedMilestones: ['Gone'] },
      { milestones: [{ id: 'a', title: 'a', done: true }, { id: 'b', title: 'b', done: false }, { id: null, title: 'New', done: false }, { id: null, title: 'new!', done: false }, { id: null, title: 'gone', done: false }] },
    );
    expect(p.milestones.map((m) => [m.id, m.done])).toEqual([['a', true], ['b', true], ['ai:new', false]]);
  });
  it('is read when there is new work, once the session is over, at most twice a day', () => {
    const hours = (h) => ago(h / 24);
    const at = (pushed, read, messages = ['Add login'], more = {}) => {
      const commits = [...messages.map((message, n) => ({ sha: `n${n}`, message })), { sha: 'old', message: 'Start' }];
      return project({
        github: { repo: 'me/spyder', pushedAt: pushed, latestCommit: { sha: commits[0].sha } },
        reading: { sha: 'old', pushedAt: hours(40), at: read },
        timeline: [{ id: 'c', type: 'commits', at: pushed, meta: { shas: commits.map((c) => c.sha), commits } }],
        ...more,
      });
    };
    expect(readingDue(project({ github: { repo: 'me/spyder', pushedAt: hours(0) } }))).toBe(true); // never read
    expect(readingDue(go({}))).toBe(false); // nothing pushed since
    expect(readingDue(at(hours(1), hours(13)))).toBe(true);
    expect(readingDue(at(hours(0.2), hours(13)))).toBe(false); // still pushing
    expect(readingDue(at(hours(1), hours(3)))).toBe(false); // read this morning
    expect(readingDueAt(at(hours(1), hours(3))) - Date.now()).toBeGreaterThan(8 * 3600000);
    // Nothing that could change the verdict: housekeeping only, or a push without commits.
    expect(readingDueAt(at(hours(1), hours(13), ['chore(deps): bump vite', 'Merge branch main']))).toBe(Infinity);
    expect(readingDue(at(hours(1), hours(13), ['chore: tidy', 'Build the login page']))).toBe(true);
    expect(readingDueAt(at(hours(1), hours(13), []))).toBe(Infinity);
    expect(readingDueAt(at(hours(1), hours(13), ['Add login'], { status: 'archived' }))).toBe(Infinity);

    const [older, newer, later] = [at(hours(5), hours(20)), at(hours(1), hours(20)), at(hours(1), hours(3))];
    expect(nextReading([later, older, newer]).p).toBe(newer);
    expect(nextReading([go({}), later]).p).toBe(later);
    expect(nextReading([go({})])).toBeNull();
  });
  it('fits the evidence in the budget, giving spare room to long sections', () => {
    const text = fit([{ title: 'A', weight: 1, body: 'short' }, { title: 'B', weight: 1, body: 'b'.repeat(9000) }, { title: 'C', weight: 1, body: '' }], 3000);
    expect(text.length).toBeLessThanOrEqual(3000);
    expect(text.length).toBeGreaterThan(2800);
    expect(text).toContain('## A\nshort');
    expect(text).not.toContain('## C');
  });
  it('removes secrets from what is sent', () => {
    const fake = `ghp_${'a'.repeat(30)}`;
    expect(redact(`x ${fake} mongodb://bob:pw123@host/db`)).toBe('x [redacted] mongodb://bob:[redacted]@host/db');
  });
});

describe('heat', () => {
  it('cools steadily from today to four months', () => {
    const heat = [0, 1, 4, 10, 19, 30, 42, 80, 119, 120, 900].map(heatAt);
    expect(heat[0]).toBe(1);
    expect(heat.at(-1)).toBe(0);
    expect(heat).toEqual([...heat].sort((a, b) => b - a));
    for (const h of [0, 0.2, 0.5, 1]) expect(metal(h).lo).toMatch(/^rgb\(\d+ \d+ \d+\)$/);
  });
});
