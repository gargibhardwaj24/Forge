import { Github, Lock, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { GitHubSignIn } from '../components/GitHubSignIn';
import { StatusTag } from '../components/ui';
import { ACTIVE_REPO_DAYS, repoOf } from '../lib/github';
import { navigate } from '../lib/router';
import { useCloud } from '../cloud';
import { useGitHub } from '../github';
import { useStore, useToast } from '../store';
import { cls, daysSince, relTime } from '../lib/util';

const TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new';

function Connect() {
  const { connect, syncing, error } = useGitHub();
  const [user, setUser] = useState('');
  const [token, setToken] = useState('');
  const [showToken, setShowToken] = useState(false);

  return (
    <form
      className="gh-connect"
      onSubmit={(e) => {
        e.preventDefault();
        if (user.trim() || token.trim()) connect(user, token);
      }}
    >
      <label className="field">
        <span className="label">GitHub username</span>
        <input value={user} onChange={(e) => setUser(e.target.value)} placeholder="octocat" autoComplete="off" />
      </label>

      {showToken ? (
        <label className="field">
          <span className="label">Access token (optional, for private repos)</span>
          <input
            type="password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="github_pat_…"
            autoComplete="off"
          />
          <span className="field-help">
            Create a{' '}
            <a href={TOKEN_URL} target="_blank" rel="noreferrer">
              fine-grained token
            </a>{' '}
            with <b>All repositories</b> and only <b>Contents: Read-only</b> + <b>Metadata: Read-only</b>. Add <b>Issues: Read-only</b> to get next steps from private issues. It stays in
            this browser and is only ever sent to api.github.com. It is never included in backups.
          </span>
        </label>
      ) : (
        <button type="button" className="link-btn" onClick={() => setShowToken(true)}>
          + Add a token for private repos
        </button>
      )}

      {error && <p className="error">{error}</p>}

      <div className="pills">
        <button className="pill solid" disabled={syncing || !(user.trim() || token.trim())}>
          <Github size={14} /> {syncing ? 'Connecting…' : 'Connect GitHub'}
        </button>
      </div>
    </form>
  );
}

function RepoRow({ repo, onTrack, linkedTo }) {
  return (
    <li className="repo">
      <div className="repo-main">
        <a href={repo.url} target="_blank" rel="noreferrer" className="repo-name">
          {repo.name}
          {repo.private && <Lock size={11} />}
        </a>
        <span className="repo-desc truncate">{repo.description || <span className="faint">No description</span>}</span>
      </div>
      <span className="repo-meta faint small">
        {repo.language && <span>{repo.language}</span>}
        <span className="mono">pushed {relTime(repo.pushedAt)}</span>
      </span>
      {linkedTo ? (
        <a href={`#/p/${linkedTo.id}`} className="repo-linked small">
          <StatusTag status={linkedTo.status} />
        </a>
      ) : (
        <button className="pill sm" onClick={() => onTrack(repo)}>
          Track
        </button>
      )}
    </li>
  );
}

export default function GitHubPage() {
  const gh = useGitHub();
  const cloud = useCloud();
  const { projects } = useStore();
  const toast = useToast();
  const [showAll, setShowAll] = useState(false);

  const linked = new Map();
  projects.forEach((p) => {
    const r = repoOf(p);
    if (r) linked.set(r.toLowerCase(), p);
  });
  const linkedOf = (r) => linked.get(r.fullName.toLowerCase());

  const active = gh.repos.filter((r) => !r.fork && !r.archived && daysSince(r.pushedAt) <= ACTIVE_REPO_DAYS);
  const untracked = active.filter((r) => !linkedOf(r));
  const rest = gh.repos.filter((r) => !active.includes(r));

  const track = (list) => {
    const made = gh.importRepos(list);
    if (made.length === 1) toast(`Tracking ${made[0].name}`, { label: 'Open', run: () => navigate(`/p/${made[0].id}`) });
    else toast(`Tracking ${made.length} repos`);
  };

  return (
    <div className="page">
      <header className="list-head">
        <h1>GitHub</h1>
        <p className="lede">Forge reads your commits so it knows what you’re really working on, and where each project stands.</p>
      </header>

      {!gh.connected ? (
        <>
          <ul className="gh-how">
            <li>
              <b>Last worked</b> comes from your latest commit, so reminders are about real inactivity.
            </li>
            <li>
              <b>Commits show up in each project’s history</b>, grouped by day.
            </li>
            <li>
              <b>Stages follow your activity.</b> Commits on an idea or paused project move it to Building. A GitHub
              release suggests marking it Shipped.
            </li>
            <li>
              <b>Repos you’re pushing to but not tracking</b> show up here, ready to add.
            </li>
          </ul>
          {cloud.configured && cloud.ready && !cloud.user && (
            <div className="gh-connect">
              <GitHubSignIn />
              <p className="field-help">
                Signs you in to Forge and connects your public repos in one step. Or connect without an account:
              </p>
            </div>
          )}
          <Connect />
        </>
      ) : (
        <>
          <div className="gh-status">
            <Github size={16} />
            <span>
              Connected as{' '}
              <a href={`https://github.com/${gh.username}`} target="_blank" rel="noreferrer" className="hl">
                @{gh.username}
              </a>
              <span className="faint">
                {' '}
                · {gh.seesPrivate ? 'public + private repos' : 'public repos only'} · synced{' '}
                {gh.lastSyncAt ? relTime(gh.lastSyncAt) : 'never'}
                {gh.rate && ` · ${gh.rate.remaining} API calls left`}
              </span>
            </span>
            <div className="pills">
              <button className="pill sm" onClick={() => gh.sync({ announce: true })} disabled={gh.syncing}>
                <RefreshCw size={13} className={cls(gh.syncing && 'spin')} /> {gh.syncing ? 'Syncing' : 'Sync now'}
              </button>
              <button
                className="pill sm ghost danger"
                onClick={() => confirm('Disconnect GitHub? Your projects and their history stay.') && gh.disconnect()}
              >
                Disconnect
              </button>
            </div>
          </div>
          {gh.error && <p className="error">{gh.error}</p>}

          <section className="group">
            <div className="section-head">
              <h3>Active on GitHub, not in Forge</h3>
              {untracked.length > 1 && (
                <button className="link-btn small" onClick={() => track(untracked)}>
                  Track all {untracked.length}
                </button>
              )}
            </div>
            {untracked.length ? (
              <ul className="repos">
                {untracked.map((r) => (
                  <RepoRow key={r.fullName} repo={r} onTrack={(x) => track([x])} />
                ))}
              </ul>
            ) : (
              <p className="muted">
                {gh.syncing && !gh.repos.length
                  ? 'Reading your repos…'
                  : `Everything you pushed to in the last ${ACTIVE_REPO_DAYS} days is tracked.`}
              </p>
            )}
          </section>

          {active.some(linkedOf) && (
            <section className="group">
              <div className="section-head">
                <h3>Tracked</h3>
              </div>
              <ul className="repos">
                {active.filter(linkedOf).map((r) => (
                  <RepoRow key={r.fullName} repo={r} linkedTo={linkedOf(r)} />
                ))}
              </ul>
            </section>
          )}

          {rest.length > 0 && (
            <section className="group">
              <button className="link-btn muted" onClick={() => setShowAll((s) => !s)}>
                {showAll ? 'Hide' : 'Show'} {rest.length} older, forked or archived repos
              </button>
              {showAll && (
                <ul className="repos">
                  {rest.map((r) => (
                    <RepoRow key={r.fullName} repo={r} linkedTo={linkedOf(r)} onTrack={(x) => track([x])} />
                  ))}
                </ul>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
