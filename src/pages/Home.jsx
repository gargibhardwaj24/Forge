import { ArrowRight, ArrowUpRight, GitCommitHorizontal } from 'lucide-react';
import { useMemo, useState } from 'react';
import Capture from '../components/Capture';
import Ingots from '../components/Ingots';
import { HeatBar, Ore } from '../components/Metal';
import Suggestion from '../components/Suggestion';
import { useGitHub } from '../github';
import Timeline from '../components/Timeline';
import { StatusTag } from '../components/ui';
import { ACTIVE, STALE_DAYS } from '../lib/constants';
import { heatOf } from '../lib/heat';
import {
  activity,
  byLastWorked,
  getNeglected,
  getNudges,
  getSuggestions,
  idleDays,
  lastContext,
  workDays,
} from '../lib/insights';
import { navigate } from '../lib/router';
import { useStore, useToast } from '../store';
import { cls, relTime } from '../lib/util';

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'Late night' : h < 12 ? 'Morning' : h < 18 ? 'Afternoon' : 'Evening';
}

const MAX_BARS = 5;

function quiet(p) {
  const d = workDays(p);
  return d === 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days`;
}

/** Your live projects as metal: hot is recent, dark is forgotten. Tap one to see where you left off. */
function Hearth({ list, lead }) {
  const { setStatus, snooze } = useStore();
  const toast = useToast();
  const [picked, setPicked] = useState(null);
  const items = useMemo(() => list.map((p) => ({ id: p.id, name: p.name, when: quiet(p), heat: heatOf(p) })), [list]);
  const at = Math.max(
    0,
    list.findIndex((p) => p.id === (list.some((x) => x.id === picked) ? picked : lead.id)),
  );
  const p = list[at];
  const d = workDays(p);
  const ctx = lastContext(p);
  const commit = p.github?.latestCommit;
  const stale = d >= STALE_DAYS;

  return (
    <section className="hearth">
      <Ingots
        items={items}
        selected={at}
        onSelect={(i) => setPicked(list[i].id)}
        label="Projects in motion"
        cols={list.length === 1 ? 3.6 : 5}
        turn={list.length === 1 ? 0.95 : 0}
      />
      <div className="hearth-now">
        <p className="hearth-text" aria-live="polite">
          <a href={`#/p/${p.id}`}>{p.name}</a>{' '}
          {stale
            ? `has been quiet for ${d} days.`
            : p.lastWorkedAt
              ? `was last worked on ${relTime(p.lastWorkedAt)}.`
              : `was added ${relTime(p.createdAt)}.`}{' '}
          {ctx ? (
            <>
              You were on <span className="hl">{ctx}</span>.
            </>
          ) : (
            'Nothing logged yet. Write down the first step and it gets easier.'
          )}
        </p>
        {p.nextAction && (
          <p className="hearth-next">
            <ArrowRight size={15} /> Next: {p.nextAction}
          </p>
        )}
        {commit && p.currentFocus && (
          <p className="hearth-next">
            <GitCommitHorizontal size={15} /> Last commit: “{commit.message}” · {relTime(commit.date)}
          </p>
        )}
        <div className="pills">
          <button className="pill solid" onClick={() => navigate(`/p/${p.id}?log=1`)}>
            {stale ? 'Pick it back up' : 'Continue'}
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
              <button
                className="pill ghost"
                onClick={() => {
                  snooze(p.id);
                  toast(`Okay, not today for ${p.name}`);
                }}
              >
                Not today
              </button>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

function Headline({ lead, any }) {
  if (!any)
    return (
      <h1>
        {greeting()}. <em>What are you making?</em>
      </h1>
    );
  if (!lead)
    return (
      <h1>
        Nothing’s in the fire. <em>Light something.</em>
      </h1>
    );
  return (
    <h1>
      {greeting()}.{' '}
      <em>
        {lead.name} is {workDays(lead) >= STALE_DAYS ? 'going cold.' : 'still hot.'}
      </em>
    </h1>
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
  const lead = nudges[0] || fresh || active[0];
  // Anything asking for attention gets a bar first, then the most recent work. Shown hottest to coldest.
  const bars = [...new Set([...nudges, ...active])].slice(0, MAX_BARS).sort((a, b) => workDays(a) - workDays(b));
  const more = nudges.slice(MAX_BARS);
  const vault = ideas.length ? ideas[new Date().getDate() % ideas.length] : null;

  return (
    <div className="page home">
      <header className="home-head">
        <Headline lead={lead} any={projects.length > 0} />
        <p className="lede">
          {active.filter((p) => p.status === 'building').length} building · {ideas.length} ideas waiting · {shipped}{' '}
          shipped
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

      {lead && <Hearth list={bars} lead={lead} />}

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
          <Ore id="first" size={210} />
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
                            {p.nextAction ? (
                              <>Next: {p.nextAction}</>
                            ) : (
                              <span className="faint">No next action set</span>
                            )}
                          </p>
                        </div>
                        <div className="row-meta">
                          <HeatBar value={p.progress} heat={heatOf(p)} size="sm" />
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
              <a href={`#/p/${vault.id}`} className="vault">
                <Ore id={vault.id} size={104} />
                <span>
                  <span className="eyebrow">An idea still waiting</span>
                  <span className="vault-name">{vault.name}</span>
                  {vault.description && <span className="muted">{vault.description}</span>}
                  <span className="faint small">captured {relTime(vault.createdAt)}</span>
                </span>
              </a>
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
