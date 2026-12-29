import { focusDraft, focusFrom } from './drafts';
import { DAY, daysSince, uid } from './util';

/*
 * Talks to the GitHub REST API straight from the browser (it allows CORS).
 * Without a token: public repos only, 60 requests/hour.
 * With a fine-grained read-only token: private repos too, 5,000 requests/hour.
 */

const API = 'https://api.github.com';
const BACKFILL_DAYS = 90;
export const ACTIVE_REPO_DAYS = 30;

let rate = null;
export const getRate = () => rate;

export class GitHubError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

export async function gh(path, token) {
  let res;
  try {
    res = await fetch(API + path, {
      headers: {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });
  } catch {
    throw new GitHubError('Couldn’t reach GitHub. Check your connection.', 0);
  }
  const remaining = res.headers.get('x-ratelimit-remaining');
  const reset = res.headers.get('x-ratelimit-reset');
  if (remaining != null) rate = { remaining: Number(remaining), reset: Number(reset) * 1000 };

  if (res.status === 404) return null;
  if (res.status === 409) return []; // empty repository
  if (!res.ok) {
    if (res.status === 401) throw new GitHubError('GitHub rejected the token. It may have expired.', 401);
    if ((res.status === 403 || res.status === 429) && remaining === '0')
      throw new GitHubError(
        `GitHub rate limit reached. Resets at ${new Date(Number(reset) * 1000).toLocaleTimeString()}. A token raises the limit.`,
        res.status,
      );
    throw new GitHubError(`GitHub returned ${res.status}`, res.status);
  }
  return res.json();
}

/** "https://github.com/a/b(.git)" → "a/b" */
export function parseRepo(url) {
  const m = /github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/?#]|$)/i.exec(url || '');
  return m ? `${m[1]}/${m[2]}` : null;
}

const slim = (r) => ({
  fullName: r.full_name,
  name: r.name,
  description: r.description || '',
  url: r.html_url,
  homepage: r.homepage || '',
  pushedAt: r.pushed_at,
  createdAt: r.created_at,
  archived: r.archived,
  fork: r.fork,
  language: r.language,
  private: r.private,
  defaultBranch: r.default_branch,
});

export const whoami = (token) => gh('/user', token);

/**
 * Whether signing in with GitHub as `login` should also set up the connection. It never replaces a different
 * username or a token the person added themselves (theirs may reach private repos; the sign-in one can't).
 */
export function adoptsSignIn(login, cfg, savedName) {
  const same = (name) => !name || name.toLowerCase() === login.toLowerCase();
  return same(cfg.username) && same(savedName) && (!cfg.token || cfg.via === 'signin');
}

export async function listRepos({ username, token }) {
  const path = token
    ? '/user/repos?sort=pushed&per_page=100&affiliation=owner,collaborator'
    : `/users/${encodeURIComponent(username)}/repos?sort=pushed&per_page=100&type=owner`;
  const data = await gh(path, token);
  if (!data) throw new GitHubError(`No GitHub user called “${username}”.`, 404);
  return data.map(slim);
}

async function getRepo(full, token) {
  const r = await gh(`/repos/${full}`, token);
  return r && slim(r);
}

async function getCommits(full, since, token, branch) {
  const sha = branch ? `&sha=${encodeURIComponent(branch)}` : '';
  const data = await gh(`/repos/${full}/commits?per_page=100&since=${encodeURIComponent(since)}${sha}`, token);
  return (data || [])
    .map((c) => ({
      sha: c.sha,
      message: (c.commit?.message || '').split('\n')[0],
      date: c.commit?.author?.date || c.commit?.committer?.date,
      url: c.html_url,
    }))
    .filter((c) => c.date);
}

async function getLatestRelease(full, token) {
  const r = await gh(`/repos/${full}/releases/latest`, token);
  return r ? { tag: r.tag_name, name: r.name || r.tag_name, date: r.published_at, url: r.html_url } : null;
}

/** Extras never fail a sync: a token may lack permission for them. */
export const optional = (promise, fallback) =>
  promise.catch((e) => {
    if (e.status === 401 || rate?.remaining === 0) throw e;
    return fallback;
  });

/** Branches a person pushed to recently, newest first (work often isn't on the default branch yet). */
async function getActiveBranches(repo, since, token) {
  const data = await optional(gh(`/repos/${repo.fullName}/activity?per_page=50`, token), []);
  const names = (data || [])
    .filter((a) => a.timestamp >= since && a.actor?.type !== 'Bot' && a.activity_type !== 'branch_deletion')
    .map((a) => (a.ref || '').replace('refs/heads/', ''))
    .filter((b) => b && b !== repo.defaultBranch);
  return [...new Set(names)].slice(0, 2);
}

async function getIssues(full, token) {
  const data = await optional(gh(`/repos/${full}/issues?state=open&per_page=20`, token), []);
  return (data || [])
    .filter((i) => !i.pull_request)
    .slice(0, 3)
    .map((i) => ({ number: i.number, title: i.title, url: i.html_url }));
}

/** Repo a project points at: an explicit link, or a GitHub URL in its links. */
export const repoOf = (p) =>
  p.github ? p.github.repo || null : p.links.map((l) => parseRepo(l.url)).find(Boolean) || null;

/**
 * Fetch what changed on GitHub for every linked project.
 * Only repos whose push time moved since the last sync cost extra requests.
 */
export async function collect(cfg, projects) {
  const repos = await listRepos(cfg);
  const mine = new Map(repos.map((r) => [r.fullName.toLowerCase(), r]));
  const updates = [];

  for (const p of projects) {
    const full = repoOf(p);
    if (!full) continue;
    let repo = mine.get(full.toLowerCase());
    // A URL in the links only auto-links if it is one of your repos; explicit links can point anywhere.
    if (!repo && !p.github?.repo) continue;
    if (!repo) repo = await getRepo(full, cfg.token);
    if (!repo) {
      updates.push({ id: p.id, missing: full });
      continue;
    }
    const g = p.github || {};
    let commits = [];
    let release = g.release ?? null;
    let issues = g.issues || [];
    let branch = g.branch || null;
    if (!g.syncedAt || g.pushedAt !== repo.pushedAt || g.focusDraft === undefined) {
      // Commit dates can predate the push, so look back two weeks past the last sync; shas dedupe.
      const since = g.syncedAt
        ? new Date(new Date(g.syncedAt).getTime() - 14 * DAY).toISOString()
        : new Date(Date.now() - BACKFILL_DAYS * DAY).toISOString();
      let branches;
      [commits, release, issues, branches] = await Promise.all([
        getCommits(repo.fullName, since, cfg.token),
        getLatestRelease(repo.fullName, cfg.token),
        getIssues(repo.fullName, cfg.token),
        getActiveBranches(repo, since, cfg.token),
      ]);
      const bySha = new Map(commits.map((c) => [c.sha, c]));
      for (const b of branches)
        for (const c of await optional(getCommits(repo.fullName, since, cfg.token, b), []))
          if (!bySha.has(c.sha)) bySha.set(c.sha, { ...c, branch: b });
      commits = [...bySha.values()].sort((a, b) => desc(a.date, b.date));
      if (commits.length) branch = commits[0].branch || null;
    }
    updates.push({ id: p.id, repo, commits, release, issues, branch });
  }
  return { repos, updates };
}

/** Calendar day of a timestamp; the server passes the user's time zone, the browser uses its own. */
const localDay = (iso, tz) => {
  const d = new Date(iso);
  if (tz) return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const desc = (a, b) => (a < b ? 1 : a > b ? -1 : 0);

/**
 * Pure: fold one repo's GitHub state into a project.
 * - commits → one timeline entry per day, and "last worked"
 * - fresh commits on an idea / planned / paused project → it's being built
 * - a release → suggest shipping; an archived repo → suggest archiving (never automatic)
 */
export function applyGitHub(p, u, now, tz) {
  if (u.missing) return { ...p, github: { ...(p.github || {}), repo: u.missing, missing: true, syncedAt: now } };

  const { repo, commits, release, issues = [], branch = null } = u;
  const g0 = p.github || {};
  const known = new Set(p.timeline.filter((e) => e.type === 'commits').flatMap((e) => e.meta.shas));
  const fresh = commits.filter((c) => !known.has(c.sha));
  let timeline = p.timeline;
  const patch = {};

  if (fresh.length) {
    timeline = [...timeline];
    const byDay = new Map();
    for (const c of fresh) {
      const k = localDay(c.date, tz);
      if (!byDay.has(k)) byDay.set(k, []);
      byDay.get(k).push(c);
    }
    for (const [day, cs] of byDay) {
      cs.sort((a, b) => desc(a.date, b.date));
      const brief = cs.map((c) => ({ sha: c.sha, message: c.message, url: c.url }));
      const i = timeline.findIndex((e) => e.type === 'commits' && e.meta.day === day);
      if (i >= 0) {
        const e = timeline[i];
        timeline[i] = {
          ...e,
          at: cs[0].date > e.at ? cs[0].date : e.at,
          meta: {
            ...e.meta,
            count: e.meta.count + cs.length,
            shas: [...e.meta.shas, ...cs.map((c) => c.sha)],
            commits: [...brief, ...e.meta.commits].slice(0, 8),
          },
        };
      } else {
        // Stable id, so the browser and the server finding the same commits produce one entry.
        timeline.push({
          id: `gh:${repo.fullName}:${day}`,
          at: cs[0].date,
          type: 'commits',
          text: '',
          meta: { day, repo: repo.fullName, count: cs.length, shas: cs.map((c) => c.sha), commits: brief.slice(0, 8) },
        });
      }
    }
    timeline.sort((a, b) => desc(a.at, b.at));
  }

  const newest = commits.reduce((m, c) => (c.date > m ? c.date : m), '');
  if (newest && (!p.lastWorkedAt || newest > p.lastWorkedAt)) patch.lastWorkedAt = newest;

  // Commits from before you paused don't undo the pause.
  const resumed = p.status !== 'paused' || newest > (p.reviewedAt || '');
  if (fresh.length && newest && resumed && daysSince(newest) <= 7 && ['idea', 'planned', 'paused'].includes(p.status)) {
    patch.status = 'building';
    patch.reviewedAt = now;
    timeline = [
      { id: `gh:start:${newest}`, at: now, type: 'status', text: 'Detected from GitHub commits', meta: { from: p.status, to: 'building' } },
      ...timeline,
    ];
  }

  const status = patch.status || p.status;
  let suggestion = null;
  if (release && !['shipped', 'archived'].includes(status) && g0.dismissed !== `release:${release.tag}`)
    suggestion = { kind: 'shipped', key: `release:${release.tag}`, text: `${release.tag} was released on GitHub`, url: release.url };
  else if (repo.archived && status !== 'archived' && g0.dismissed !== 'archived')
    suggestion = { kind: 'archived', key: 'archived', text: 'The repo is archived on GitHub' };

  const latestCommit = commits.length ? [...commits].sort((a, b) => desc(a.date, b.date))[0] : g0.latestCommit || null;
  const hasLink = p.links.some((l) => parseRepo(l.url)?.toLowerCase() === repo.fullName.toLowerCase());

  const out = {
    ...p,
    ...patch,
    timeline,
    links: hasLink ? p.links : [{ id: uid(), url: repo.url }, ...p.links],
    github: {
      repo: repo.fullName,
      url: repo.url,
      homepage: repo.homepage,
      private: repo.private,
      archived: repo.archived,
      pushedAt: repo.pushedAt,
      syncedAt: now,
      latestCommit,
      focusDraft: (commits.length ? focusFrom(commits, branch) : '') || g0.focusDraft || '',
      branch,
      issues,
      release,
      suggestion,
      dismissed: g0.dismissed || null,
      missing: false,
    },
  };
  // Commits newer than what you wrote say what you're on now. The AI reading refines this when it's set up.
  const draft = focusDraft(out);
  return draft ? { ...out, currentFocus: draft.text } : out;
}

/** Commits per local day, from the timeline (for the activity strip). */
export function commitDays(p) {
  const m = new Map();
  for (const e of p.timeline) {
    if (e.type === 'commits') m.set(e.meta.day, (m.get(e.meta.day) || 0) + e.meta.count);
    else if (e.type === 'log' || e.type === 'done' || e.type === 'milestone') {
      const k = localDay(e.at);
      m.set(k, (m.get(k) || 0) + 1);
    }
  }
  return m;
}

export { localDay };
