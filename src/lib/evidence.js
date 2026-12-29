import { gh, optional } from './github';

/*
 * Gathers what a person would look at to judge how far along a repo is, as one text for the AI to read.
 * Costs up to 13 GitHub requests, so it only runs when a repo has new pushes.
 * The AI's free plan allows little text, so sections share a budget and short ones leave room for the rest.
 */

const BUDGET = 12500;
const SKIP = /(^|\/)(node_modules|dist|build|vendor|\.next|\.git|coverage|__pycache__|\.venv|venv)\//;
const LOCKS = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|poetry\.lock|Cargo\.lock|composer\.lock|Gemfile\.lock)$/;
const SECRET_FILES = /(^|\/)(\.env[^/]*|[^/]*\.(pem|key|p12|pfx|keystore)|id_rsa[^/]*|[^/]*(credentials?|secrets?)[^/]*\.(json|ya?ml|toml|ini|txt))$/i;
const SECRETS =
  /\b(gh[pousr]_\w{20,}|github_pat_\w{20,}|sk-[\w-]{20,}|sb_secret_\w+|AKIA[0-9A-Z]{16}|AIza[\w-]{30,}|xox[abprs]-[\w-]{10,}|eyJ[\w-]{15,}\.[\w-]{15,}\.[\w-]+)|-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)|(?<=:\/\/[^\s:/@]+:)[^\s@/]+(?=@)/g;
const PLANS = /^(docs\/)?(todo|roadmap|plan|spec|changelog)(\.md|\.txt)?$/i;
const MANIFEST = /^(package\.json|pyproject\.toml|requirements\.txt|Cargo\.toml|go\.mod|pubspec\.yaml|pom\.xml|composer\.json|Gemfile)$/;

const CHORES = /^(chore|ci|build|style|release|bump)\b|\bdeps\b|^v?\d+\.\d+/i;
const CODE = /\.(jsx?|tsx?|vue|svelte|py|go|rs|java|kt|swift|dart|rb|php|cs|c|cpp|h|sql|html|css|ipynb)$/i;
const depth = (f) => f.split('/').length;
/** Commit message without sign-off lines. */
const said = (c) => (c.commit?.message || '').replace(/^(co-authored-by|signed-off-by):.*$/gim, '').trim();

export const redact = (s) => s.replace(SECRETS, '[redacted]');
/** Cuts long text and says so, so the reader knows it isn't seeing everything. */
const cut = (s, n) => (s.length > n ? `${s.slice(0, n)}\n[cut: ${s.length - n} more characters]` : s);

function decode(file) {
  if (!file?.content) return '';
  const bytes = Uint8Array.from(atob(file.content.replace(/\s/g, '')), (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/** Splits `budget` characters by weight; what a section doesn't need goes to the others. */
export function fit(sections, budget) {
  const left = sections.filter((s) => s.body).map((s) => ({ ...s, body: redact(s.body) }));
  let room = budget - left.reduce((n, s) => n + s.title.length + 40, 0);
  let weight = left.reduce((n, s) => n + s.weight, 0);
  const size = new Map();
  for (const s of [...left].sort((a, b) => a.body.length / a.weight - b.body.length / b.weight)) {
    const share = Math.min(s.body.length, Math.max(0, Math.floor((room * s.weight) / weight)));
    size.set(s.title, share);
    room -= share;
    weight -= s.weight;
  }
  return left.map((s) => `## ${s.title}\n${cut(s.body, size.get(s.title))}`).join('\n\n');
}

/** "src/pages: Home.jsx, Lists.jsx" says the same as full paths in far less text. */
function folders(files) {
  const by = new Map();
  for (const f of files) {
    const i = f.lastIndexOf('/');
    const dir = i < 0 ? '.' : f.slice(0, i);
    by.set(dir, [...(by.get(dir) || []), f.slice(i + 1)]);
  }
  return [...by].map(([dir, names]) => `${dir}: ${names.slice(0, 15).join(', ')}${names.length > 15 ? ` +${names.length - 15} more` : ''}`).join('\n');
}

/** Only the parts of package.json that say what the project does. */
function manifest(name, body) {
  if (name !== 'package.json') return body;
  try {
    const { description, version, scripts, dependencies } = JSON.parse(body);
    return JSON.stringify({ description, version, scripts, dependencies: Object.keys(dependencies || {}) });
  } catch {
    return body;
  }
}

const day = (iso) => (iso || '').slice(0, 10);

export async function gatherEvidence(p, token) {
  const g = p.github;
  const base = `/repos/${g.repo}`;
  const ref = g.branch ? `sha=${encodeURIComponent(g.branch)}&` : '';
  const get = (path, fallback) => optional(gh(base + path, token), fallback);

  const [rawCommits, tree, readme, tickets] = await Promise.all([
    gh(`${base}/commits?${ref}per_page=60`, token),
    get(`/git/trees/${encodeURIComponent(g.branch || 'HEAD')}?recursive=1`, null),
    get('/readme', null),
    get('/issues?state=all&sort=updated&per_page=40', []),
  ]);
  const commits = rawCommits || [];
  if (!commits.length) return null;

  const files = (tree?.tree || []).filter((f) => f.type === 'blob' && !SKIP.test(f.path)).map((f) => f.path);
  files.sort((a, b) => depth(a) - depth(b));
  const wanted = [...files.filter((f) => MANIFEST.test(f)).slice(0, 1), ...files.filter((f) => PLANS.test(f)).slice(0, 2)];
  // Look inside commits that build something before dependency bumps and the like.
  const own = commits.filter((c) => (c.parents?.length ?? 1) < 2);
  const recent = [...own.filter((c) => !CHORES.test(said(c))), ...own.filter((c) => CHORES.test(said(c)))].slice(0, 5);
  const [docs, details] = await Promise.all([
    Promise.all(wanted.map(async (f) => [f, decode(await get(`/contents/${f.split('/').map(encodeURIComponent).join('/')}`, null))])),
    Promise.all(recent.map((c) => get(`/commits/${c.sha}`, null))),
  ]);

  const diffs = details.filter(Boolean).map((c) => {
    const parts = (c.files || [])
      .filter((f) => !SKIP.test(f.filename) && !LOCKS.test(f.filename))
      .sort((a, b) => CODE.test(b.filename) - CODE.test(a.filename))
      .map((f) => {
        const head = `${f.status} ${f.filename} (+${f.additions} -${f.deletions})`;
        return f.patch && !SECRET_FILES.test(f.filename) ? `${head}\n${cut(f.patch, 700)}` : head;
      });
    return `### ${c.sha.slice(0, 7)} ${c.commit.message.split('\n')[0]}\n${cut(parts.join('\n'), 2500)}`;
  });
  const issues = [...(tickets || [])]
    .sort((a, b) => (a.state === b.state ? 0 : a.state === 'open' ? -1 : 1))
    .map((i) => `- ${i.state} ${i.pull_request ? 'PR' : 'issue'}: ${cut(i.title, 100)}`);

  const text = fit(
    [
      {
        title: 'Repo',
        weight: 3,
        body: [
          `${g.repo}${g.archived ? ' (archived on GitHub)' : ''}`,
          g.homepage && `Website: ${g.homepage}`,
          g.release ? `Latest release: ${g.release.tag} on ${day(g.release.date)}` : 'No releases',
          g.branch && `Current work is on branch ${g.branch}`,
        ]
          .filter(Boolean)
          .join('\n'),
      },
      {
        title: `Commits, newest first (${commits.length === 60 ? 'the latest 60; there are more' : `all ${commits.length}`})`,
        weight: 6,
        body: commits
          .map((c) => `- ${day(c.commit?.author?.date)} ${said(c).replace(/\s*\n+\s*/g, ' / ').slice(0, 160)}`)
          .join('\n'),
      },
      { title: 'What the latest commits changed', weight: 10, body: diffs.join('\n\n') },
      { title: 'README', weight: 6, body: decode(readme) },
      ...docs.map(([f, body]) => ({ title: f, weight: 3, body: manifest(f, body) })),
      { title: 'Issues and pull requests', weight: 2, body: issues.join('\n') },
      { title: `Files (${files.length}${tree?.truncated ? '+' : ''})`, weight: 5, body: folders(files) },
    ],
    BUDGET,
  );

  return { text, commits: commits.length, sha: commits[0].sha, commitAt: commits[0].commit?.author?.date || g.pushedAt };
}
