import { ArrowRight } from 'lucide-react';
import { useState } from 'react';
import Capture from '../components/Capture';
import { Empty, LinkIcon, Progress, StatusTag } from '../components/ui';
import { STALE_DAYS } from '../lib/constants';
import { byLastWorked, getNeglected, idleDays, lastContext, workDays } from '../lib/insights';
import { navigate } from '../lib/router';
import { useStore, useToast } from '../store';
import { cls, daysSince, fmtDate, linkMeta, relTime } from '../lib/util';

function Head({ title, children }) {
  return (
    <header className="list-head">
      <h1>{title}</h1>
      {children && <p className="lede">{children}</p>}
    </header>
  );
}

/* ───────────────────────── Ideas ───────────────────────── */

export function Ideas() {
  const { projects, setStatus } = useStore();
  const toast = useToast();
  const ideas = projects.filter((p) => p.status === 'idea').sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const promote = (p, status) => {
    setStatus(p.id, status);
    toast(status === 'building' ? `Building ${p.name}. Go.` : `${p.name} is now planned`);
    navigate(`/p/${p.id}`);
  };

  return (
    <div className="page">
      <Head title="Ideas">Raw thoughts. Capture freely, build selectively.</Head>
      <Capture autoFocus />
      {ideas.length === 0 ? (
        <Empty title="The vault is empty">Ideas you capture land here until you decide to build them.</Empty>
      ) : (
        <ul className="ideas">
          {ideas.map((p) => (
            <li key={p.id} className="idea">
              <a href={`#/p/${p.id}`} className="idea-main">
                <span className="idea-name">{p.name}</span>
                {p.description ? (
                  <span className="idea-desc">{p.description}</span>
                ) : (
                  <span className="idea-desc faint">No description yet</span>
                )}
              </a>
              <span className="idea-age mono faint">{relTime(p.createdAt)}</span>
              <div className="idea-actions">
                <button className="pill sm" onClick={() => promote(p, 'planned')}>
                  Plan it
                </button>
                <button className="pill sm solid" onClick={() => promote(p, 'building')}>
                  Start building
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ───────────────────────── Ongoing ───────────────────────── */

function OngoingRow({ p }) {
  const idle = idleDays(p);
  return (
    <li>
      <a href={`#/p/${p.id}`} className="orow">
        <div className="orow-top">
          <span className="orow-name">{p.name}</span>
          <span className={cls('mono small', idle >= STALE_DAYS ? 'warn' : 'faint')}>
            {p.lastWorkedAt ? `worked ${relTime(p.lastWorkedAt)}` : `added ${relTime(p.createdAt)}`}
          </span>
        </div>
        <div className="orow-grid">
          <p>
            <span className="label">On</span>
            {p.currentFocus || <span className="faint">—</span>}
          </p>
          <p>
            <span className="label">Next</span>
            {p.nextAction || <span className="faint">—</span>}
          </p>
          <div className="orow-progress">
            <Progress value={p.progress} thin />
            <span className="mono small">{p.progress}%</span>
          </div>
        </div>
      </a>
    </li>
  );
}

export function Ongoing() {
  const { projects } = useStore();
  const sections = [
    ['building', 'Building'],
    ['planned', 'Planned'],
    ['paused', 'Paused'],
  ];
  const total = projects.filter((p) => ['building', 'planned', 'paused'].includes(p.status)).length;

  return (
    <div className="page">
      <Head title="Ongoing">Everything between “I should build this” and “it’s live”.</Head>
      {total === 0 && <Empty title="Nothing on the go">Promote an idea to start tracking it here.</Empty>}
      {sections.map(([s, label]) => {
        const list = projects.filter((p) => p.status === s).sort(byLastWorked);
        if (!list.length) return null;
        return (
          <section key={s} className="group">
            <h3 className="group-label">
              {label} <span className="mono faint">{list.length}</span>
            </h3>
            <ul className="orows">
              {list.map((p) => (
                <OngoingRow key={p.id} p={p} />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

/* ───────────────────────── Built ───────────────────────── */

export function Built() {
  const { projects } = useStore();
  const built = projects
    .filter((p) => p.status === 'shipped')
    .sort((a, b) => (b.shippedAt || '').localeCompare(a.shippedAt || ''));

  return (
    <div className="page">
      <Head title="Built">
        {built.length ? `${built.length} things you actually finished.` : 'Your shipped work will live here.'}
      </Head>
      {built.length === 0 ? (
        <Empty title="Nothing shipped yet">The first one is the hardest. Pick the closest project and finish it.</Empty>
      ) : (
        <div className="shelf">
          {built.map((p) => {
            const took = p.shippedAt ? daysSince(p.createdAt) - daysSince(p.shippedAt) : null;
            return (
              <article key={p.id} className="trophy" onClick={() => navigate(`/p/${p.id}`)}>
                <p className="mono faint small">shipped {fmtDate(p.shippedAt || p.lastWorkedAt || p.createdAt)}</p>
                <h3>{p.name}</h3>
                {p.description && <p className="muted">{p.description}</p>}
                {took != null && (
                  <p className="trophy-arc mono">
                    idea <ArrowRight size={12} /> shipped in {took} days
                  </p>
                )}
                <div className="trophy-foot">
                  <span className="faint small">{p.stack.join(' · ')}</span>
                  <span className="trophy-links">
                    {p.links.map((l) => (
                      <a
                        key={l.id}
                        href={l.url}
                        target="_blank"
                        rel="noreferrer"
                        title={linkMeta(l.url).label}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <LinkIcon url={l.url} />
                      </a>
                    ))}
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ───────────────────────── Archive ───────────────────────── */

export function ArchivePage() {
  const { projects, setStatus, remove } = useStore();
  const list = projects.filter((p) => p.status === 'archived');
  return (
    <div className="page">
      <Head title="Archive">Killed, abandoned, or just not right now. Nothing is lost.</Head>
      {list.length === 0 ? (
        <Empty title="Nothing archived">Projects you let go of end up here.</Empty>
      ) : (
        <ul className="ideas">
          {list.map((p) => (
            <li key={p.id} className="idea">
              <a href={`#/p/${p.id}`} className="idea-main">
                <span className="idea-name">{p.name}</span>
                <span className="idea-desc">
                  {p.timeline.find((e) => e.meta?.to === 'archived')?.text || p.description || ''}
                </span>
              </a>
              <span className="idea-age mono faint">{p.progress}% done</span>
              <div className="idea-actions">
                <button className="pill sm" onClick={() => setStatus(p.id, 'idea')}>
                  Back to ideas
                </button>
                <button
                  className="pill sm ghost danger"
                  onClick={() => confirm(`Delete “${p.name}” and its history for good?`) && remove(p.id)}
                >
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ───────────────────────── Review ───────────────────────── */

export function Review() {
  const { projects, setStatus } = useStore();
  const toast = useToast();
  const [handled, setHandled] = useState([]);
  const list = getNeglected(projects);

  const act = (p, status, msg) => {
    setStatus(p.id, status);
    setHandled((h) => [...h, p.name]);
    toast(msg);
    if (status === 'building') navigate(`/p/${p.id}?log=1`);
  };

  return (
    <div className="page">
      <Head title="Needs a decision">
        {list.length
          ? `${list.length} ${list.length === 1 ? 'project hasn’t' : 'projects haven’t'} been touched in 30+ days. Be honest with yourself.`
          : 'Nothing is gathering dust.'}
      </Head>

      {list.length === 0 && (
        <Empty title={handled.length ? `Sorted ${handled.length} today. Clean slate.` : 'All clear'}>
          Projects resurface here after 30 days without activity.
        </Empty>
      )}

      <ul className="review">
        {list.map((p) => {
          const ctx = lastContext(p);
          return (
            <li key={p.id}>
              <div className="review-top">
                <a href={`#/p/${p.id}`} className="review-name">
                  {p.name}
                </a>
                <StatusTag status={p.status} />
                <span className="mono warn small">{workDays(p)} days quiet</span>
              </div>
              <p className="muted">
                {ctx ? (
                  <>
                    Last time you were on <span className="hl">{ctx}</span>. It’s {p.progress}% done.
                  </>
                ) : (
                  <>No work logged since you added it.</>
                )}
              </p>
              <div className="pills">
                <button className="pill solid" onClick={() => act(p, 'building', `Back on ${p.name}`)}>
                  Continue
                </button>
                <button className="pill" onClick={() => act(p, 'paused', `${p.name} paused, will check again in 30 days`)}>
                  {p.status === 'paused' ? 'Keep paused' : 'Pause'}
                </button>
                <button className="pill" onClick={() => act(p, 'idea', `${p.name} went back to ideas`)}>
                  Back to ideas
                </button>
                <button className="pill ghost danger" onClick={() => act(p, 'archived', `${p.name} archived`)}>
                  Archive it
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
