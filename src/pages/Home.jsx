import { ArrowRight, ArrowUpRight, GitCommitHorizontal } from 'lucide-react';
import Capture from '../components/Capture';
import Suggestion from '../components/Suggestion';
import { useGitHub } from '../github';
import Timeline from '../components/Timeline';
import { Progress, StatusTag } from '../components/ui';
import { ACTIVE, STALE_DAYS } from '../lib/constants';
import { activity, byLastWorked, getNeglected, getNudges, getSuggestions, idleDays, lastContext, workDays } from '../lib/insights';
import { navigate } from '../lib/router';
import { useStore, useToast } from '../store';
import { cls, relTime } from '../lib/util';

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'Late night' : h < 12 ? 'Morning' : h < 18 ? 'Afternoon' : 'Evening';
}

function Spotlight({ p, stale }) {
  const { setStatus, snooze } = useStore();
  const toast = useToast();
  const ctx = lastContext(p);
  const d = workDays(p);
  const commit = p.github?.latestCommit;

  return (
    <section className="spotlight">
      <p className="eyebrow">{stale ? 'Pick up where you left off' : 'Your last session'}</p>
      <h2 className="spot-title">
        {stale ? (
          <>
            You haven’t worked on <a href={`#/p/${p.id}`}>{p.name}</a> in {d} days.
          </>
        ) : (
          <>
            <a href={`#/p/${p.id}`}>{p.name}</a>, {relTime(p.lastWorkedAt || p.createdAt)}.
          </>
        )}
      </h2>
      {ctx ? (
        <p className="spot-ctx">
          You were working on <span className="hl">{ctx}</span> last time.
          {stale && ' Want to continue?'}
        </p>
      ) : (
        <p className="spot-ctx">Nothing logged yet. Write down the first step and it gets easier.</p>
      )}
      {p.nextAction && (
        <p className="spot-next">
          <ArrowRight size={14} /> Next: {p.nextAction}
        </p>
      )}
      {commit && p.currentFocus && (
        <p className="spot-next">
          <GitCommitHorizontal size={14} /> Last commit: “{commit.message}” · {relTime(commit.date)}
        </p>
      )}
      <div className="spot-foot">
        <div className="spot-progress">
          <span className="mono">{p.progress}%</span>
          <Progress value={p.progress} />
        </div>
        <div className="pills">
          <button className="pill solid" onClick={() => navigate(`/p/${p.id}?log=1`)}>
            Continue
          </button>
          {stale && (
            <>
              <button
                className="pill"
                onClick={() => {
                  setStatus(p.id, 'paused');
                  toast(`${p.name} paused. It’ll come back to you later.`);
                }}
              >
                Pause it
              </button>
              <button className="pill ghost" onClick={() => snooze(p.id)}>
                Not today
              </button>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

export default function Home() {
  const { projects, snooze } = useStore();
  const nudges = getNudges(projects);
  const neglected = getNeglected(projects);
  const active = projects.filter((p) => ACTIVE.includes(p.status)).sort(byLastWorked);
  const ideas = projects.filter((p) => p.status === 'idea');
  const shipped = projects.filter((p) => p.status === 'shipped').length;
  const recent = activity(projects, 7);
  const suggestions = getSuggestions(projects);
  const gh = useGitHub();

  const fresh = active.find((p) => idleDays(p) < STALE_DAYS);
  const [lead, ...more] = nudges;
  const vault = ideas.length ? ideas[new Date().getDate() % ideas.length] : null;

  return (
    <div className="page home">
      <header className="home-head">
        <p className="eyebrow mono">
          {new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}
        </p>
        <h1>
          {greeting()}, <span className="accent">builder.</span>
        </h1>
        <p className="lede">
          {active.filter((p) => p.status === 'building').length} building · {ideas.length} ideas waiting ·{' '}
          {shipped} shipped
          <span className="faint">
            {' · '}
            {gh.connected ? (
              <a href="#/github" className="u-hover">
                {gh.syncing ? 'syncing GitHub…' : `GitHub synced ${gh.lastSyncAt ? relTime(gh.lastSyncAt) : ''}`}
              </a>
            ) : (
              <a href="#/github" className="accent u-hover">
                connect GitHub
              </a>
            )}
          </span>
        </p>
      </header>

      <Capture />

      {neglected.length > 0 && (
        <a href="#/review" className="strip">
          <span className="pulse" />
          <span>
            <b>{neglected.length}</b> {neglected.length === 1 ? 'project hasn’t' : 'projects haven’t'} been touched in
            30+ days. Decide what happens to {neglected.length === 1 ? 'it' : 'them'}.
          </span>
          <ArrowUpRight size={16} />
        </a>
      )}

      {suggestions.length > 0 && (
        <div className="suggest-list">
          {suggestions.map((p) => (
            <Suggestion key={p.id} p={p} showName />
          ))}
        </div>
      )}

      {lead ? <Spotlight p={lead} stale /> : fresh && <Spotlight p={fresh} />}

      {more.length > 0 && (
        <ul className="drift">
          {more.map((p) => (
            <li key={p.id}>
              <p>
                <a href={`#/p/${p.id}`}>{p.name}</a> has been quiet for {workDays(p)} days
                {lastContext(p) && (
                  <>
                    {' '}
                    — you were on <span className="hl">{lastContext(p)}</span>
                  </>
                )}
                .
              </p>
              <div className="drift-actions">
                <button className="link-btn" onClick={() => navigate(`/p/${p.id}?log=1`)}>
                  Continue
                </button>
                <button className="link-btn muted" onClick={() => snooze(p.id)}>
                  Later
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {projects.length === 0 ? (
        <section className="first">
          <h2>Start with something you’re already building.</h2>
          <p className="muted">
            {gh.connected
              ? 'Pick a repo and Forge will work out where it stands. Or type an idea above.'
              : 'Connect GitHub and Forge will work out where your repos stand. Or type an idea above.'}
          </p>
          <a href="#/github" className="pill solid">
            {gh.connected ? 'Choose from your repos' : 'Connect GitHub'}
          </a>
        </section>
      ) : (
      <div className="home-cols">
        <section>
          <div className="section-head">
            <h3>In motion</h3>
            <a href="#/ongoing" className="muted small">
              All ongoing
            </a>
          </div>
          {active.length === 0 ? (
            <p className="muted">Nothing in motion. Pick an idea and give it a first step.</p>
          ) : (
            <ul className="rows">
              {active.map((p) => {
                const idle = idleDays(p);
                return (
                  <li key={p.id}>
                    <a href={`#/p/${p.id}`} className="row">
                      <div className="row-main">
                        <div className="row-title">
                          <span>{p.name}</span>
                          <StatusTag status={p.status} />
                        </div>
                        <p className="row-sub truncate">
                          {p.nextAction ? <>Next: {p.nextAction}</> : <span className="faint">No next action set</span>}
                        </p>
                      </div>
                      <div className="row-meta">
                        <Progress value={p.progress} thin />
                        <span className={cls('mono small', idle >= STALE_DAYS ? 'warn' : 'faint')}>
                          {relTime(p.lastWorkedAt || p.createdAt)}
                        </span>
                      </div>
                    </a>
                  </li>
                );
              })}
            </ul>
          )}

          {vault && (
            <div className="vault">
              <p className="eyebrow">From the idea vault</p>
              <a href={`#/p/${vault.id}`} className="vault-name">
                {vault.name}
              </a>
              {vault.description && <p className="muted">{vault.description}</p>}
              <p className="faint small mono">captured {relTime(vault.createdAt)}</p>
            </div>
          )}
        </section>

        <section>
          <div className="section-head">
            <h3>Lately</h3>
          </div>
          {recent.length ? <Timeline events={recent} showProject /> : <p className="muted">No activity yet.</p>}
        </section>
      </div>
      )}
    </div>
  );
}
