import { Check, ChevronRight, GitCommitHorizontal, Github, Pause, Play, Plus, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import Ingots from '../components/Ingots';
import { HeatBar, Piece } from '../components/Metal';
import Suggestion from '../components/Suggestion';
import Timeline from '../components/Timeline';
import { useCloud } from '../cloud';
import { useGitHub } from '../github';
import { commitDays, localDay, parseRepo } from '../lib/github';
import { AutoTextarea, Empty, Inline, LinkIcon } from '../components/ui';
import { ACTIVE, GROUPS, LIFECYCLE, STALE_DAYS, STATUS, STATUS_ORDER, groupOf } from '../lib/constants';
import { nextDraft } from '../lib/drafts';
import { heatOf, heatWord } from '../lib/heat';
import { idleDays, lastContext, workDays } from '../lib/insights';
import { readingDueAt } from '../lib/reading';
import { navigate } from '../lib/router';
import { useStore, useToast } from '../store';
import { cls, daysSince, fmtDate, linkMeta, normalizeUrl, relTime } from '../lib/util';

const STEP_LABEL = { idea: 'Idea', planned: 'Planned', building: 'Building', shipped: 'Shipped' };

function Lifecycle({ p }) {
  const { setStatus } = useStore();
  const toast = useToast();
  const effective = p.status === 'paused' ? 'building' : p.status;
  const idx = LIFECYCLE.indexOf(effective);

  const go = (s) => {
    if (s === p.status) return;
    setStatus(p.id, s);
    if (s === 'shipped') toast(`${p.name} shipped. That’s one more than most people.`);
  };

  const cta = {
    idea: ['planned', 'Turn into a project'],
    planned: ['building', 'Start building'],
    building: ['shipped', 'Mark as shipped'],
    paused: ['building', 'Resume'],
    archived: ['idea', 'Restore to ideas'],
  }[p.status];

  return (
    <div className="lifecycle">
      <ol className={cls('steps', p.status === 'archived' && 'dim')}>
        {LIFECYCLE.map((s, i) => (
          <li key={s}>
            <button
              className={cls(
                'step',
                i < idx && 'past',
                i === idx && 'now',
                i === idx && p.status === 'paused' && 'paused',
              )}
              onClick={() => go(s)}
              title={`Set status: ${STATUS[s].label}`}
            >
              <span className="step-dot">{i < idx && <Check size={10} strokeWidth={3} />}</span>
              {i === idx && p.status === 'paused' ? 'Paused' : STEP_LABEL[s]}
            </button>
          </li>
        ))}
      </ol>
      <div className="pills">
        {p.status === 'building' && (
          <button className="pill ghost" onClick={() => go('paused')}>
            <Pause size={13} /> Pause
          </button>
        )}
        {p.status !== 'archived' && p.status !== 'shipped' && (
          <button className="pill ghost" onClick={() => go('archived')}>
            Archive
          </button>
        )}
        {cta && (
          <button className="pill solid" onClick={() => go(cta[0])}>
            {p.status === 'paused' && <Play size={13} />} {cta[1]}
          </button>
        )}
      </div>
    </div>
  );
}

function Draft({ draft, onUse, onDismiss }) {
  if (!draft) return null;
  return (
    <div className="draft">
      <p>
        <span className="hl">{draft.text}</span> <span className="faint">· {draft.why}</span>
      </p>
      <button className="link-btn" onClick={onUse}>
        Use this
      </button>
      <button className="icon-btn" onClick={onDismiss} aria-label="Dismiss suggestion" title="Dismiss">
        <X size={13} />
      </button>
    </div>
  );
}

/** Where the project stands according to its repo, and why. */
function Reading({ p }) {
  const gh = useGitHub();
  const { user, configured } = useCloud();
  const r = p.reading;
  if (!p.github?.repo || p.github.missing || p.status === 'archived') return null;
  const busy = gh.reading === p.id;
  const next = Math.max(readingDueAt(p), gh.readAfter);
  const at = new Date(next);
  const soon = next - Date.now() < 120000;

  if (!user)
    return configured ? (
      <p className="reading-foot faint">
        <a href="#/account" className="u">
          Sign in
        </a>{' '}
        and Forge reads this repo to work out its stage and progress.
      </p>
    ) : null;

  return (
    <section className="reading" aria-live="polite">
      {r && <p className="reading-text">{r.summary}</p>}
      {r?.reasons.length > 0 && (
        <ul>
          {r.reasons.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      )}
      <p className="reading-foot faint">
        {busy
          ? 'Reading the repo…'
          : r
            ? `Read from the repo ${relTime(r.at)}${r.confidence === 'low' ? ', but there wasn’t much to go on' : ''}`
            : 'Not read yet'}
        {!busy &&
          next < Infinity &&
          (soon
            ? ' · in line to be read'
            : ` · ${r ? 'new work gets' : 'will be'} read around ${at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}${
                at.toDateString() === new Date().toDateString() ? '' : ' tomorrow'
              }`)}
        {!busy && (
          <button className="link-btn" disabled={Boolean(gh.reading)} onClick={() => gh.read(p.id)}>
            {r ? 'Read again' : 'Read it now'}
          </button>
        )}
      </p>
      {gh.readError && !busy && <p className="error small">{gh.readError}</p>}
    </section>
  );
}

function NowPanel({ p, autoLog }) {
  const { setFocus, update, nextDone, log, dismissDraft } = useStore();
  const nd = nextDraft(p);
  const toast = useToast();
  const [text, setText] = useState('');
  const [focusNext, setFocusNext] = useState(0);
  const logRef = useRef(null);

  useEffect(() => {
    if (autoLog) logRef.current?.focus();
  }, [autoLog, p.id]);

  const submit = () => {
    const t = text.trim();
    if (!t) return;
    log(p.id, t);
    setText('');
    toast('Logged.');
  };

  return (
    <section className="now">
      <div className="now-field">
        <span className="label">Working on</span>
        <Inline
          value={p.currentFocus}
          onCommit={(t) => setFocus(p.id, t)}
          placeholder="What are you in the middle of?"
          className="now-input"
        />
        {p.github?.latestCommit && (
          <a className="now-commit truncate" href={p.github.latestCommit.url} target="_blank" rel="noreferrer">
            <GitCommitHorizontal size={13} /> {p.github.latestCommit.message}
            <span className="mono"> · {relTime(p.github.latestCommit.date)}</span>
          </a>
        )}
      </div>
      <div className="now-field">
        <span className="label">Next action</span>
        <Inline
          value={p.nextAction}
          onCommit={(t) => update(p.id, { nextAction: t })}
          placeholder="The very next concrete step"
          className="now-input"
          focusKey={focusNext}
        />
        <Draft
          draft={nd}
          onUse={() => update(p.id, { nextAction: nd.text })}
          onDismiss={() => dismissDraft(p.id, 'next', nd.text)}
        />
        {p.nextAction && (
          <button
            className="done-btn"
            onClick={() => {
              nextDone(p.id);
              setFocusNext((k) => k + 1);
              toast('Nice. What’s the next step?');
            }}
            title="Mark the next action done"
          >
            <Check size={14} /> Done
          </button>
        )}
      </div>
      <div className="composer">
        <textarea
          ref={logRef}
          rows={2}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit();
          }}
          placeholder="What did you get done this session?"
        />
        <div className="composer-foot">
          <span className="faint small mono">⌘↵ to log</span>
          <button className="pill solid sm" disabled={!text.trim()} onClick={submit}>
            Log session
          </button>
        </div>
      </div>
    </section>
  );
}

function Milestones({ p }) {
  const { addMilestone, toggleMilestone, removeMilestone } = useStore();
  const [v, setV] = useState('');
  const done = p.milestones.filter((m) => m.done).length;

  return (
    <section className="block">
      <div className="section-head">
        <h3>Milestones</h3>
        {p.milestones.length > 0 && (
          <span className="mono faint small">
            {done}/{p.milestones.length}
          </span>
        )}
      </div>
      <ul className="milestones">
        {p.milestones.map((m) => (
          <li key={m.id} className={cls(m.done && 'done')}>
            <button className="check" onClick={() => toggleMilestone(p.id, m.id)} aria-label="Toggle milestone">
              {m.done && <Check size={11} strokeWidth={3} />}
            </button>
            <span className="ms-title">{m.title}</span>
            {m.doneAt && <span className="mono faint small">{fmtDate(m.doneAt)}</span>}
            <button className="icon-btn hover-only" onClick={() => removeMilestone(p.id, m.id)} aria-label="Remove">
              <X size={13} />
            </button>
          </li>
        ))}
      </ul>
      <form
        className="add-line"
        onSubmit={(e) => {
          e.preventDefault();
          if (v.trim()) addMilestone(p.id, v.trim());
          setV('');
        }}
      >
        <Plus size={14} />
        <input value={v} onChange={(e) => setV(e.target.value)} placeholder="Add a milestone" />
      </form>
    </section>
  );
}

function Notes({ p }) {
  const { update } = useStore();
  const [v, setV] = useState(p.notes);
  useEffect(() => setV(p.notes), [p.notes]);
  return (
    <section className="block">
      <div className="section-head">
        <h3>Notes</h3>
      </div>
      <AutoTextarea
        value={v}
        onChange={setV}
        onBlur={() => v !== p.notes && update(p.id, { notes: v })}
        placeholder="Decisions, gotchas, links to read, things future-you should know…"
        className="notes"
        minRows={3}
      />
    </section>
  );
}

function Stack({ p }) {
  const { update } = useStore();
  const [v, setV] = useState('');
  return (
    <div className="chips">
      {p.stack.map((s) => (
        <span key={s} className="chip">
          {s}
          <button onClick={() => update(p.id, { stack: p.stack.filter((x) => x !== s) })} aria-label={`Remove ${s}`}>
            <X size={11} />
          </button>
        </span>
      ))}
      <input
        className="chip-input"
        value={v}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ',') && v.trim()) {
            e.preventDefault();
            const t = v.trim().replace(/,$/, '');
            if (!p.stack.includes(t)) update(p.id, { stack: [...p.stack, t] });
            setV('');
          }
          if (e.key === 'Backspace' && !v && p.stack.length) update(p.id, { stack: p.stack.slice(0, -1) });
        }}
        placeholder={p.stack.length ? '+' : 'React, Go…'}
      />
    </div>
  );
}

function Links({ p }) {
  const { update } = useStore();
  const [v, setV] = useState('');
  return (
    <div className="links">
      {p.links.map((l) => (
        <div key={l.id} className="link">
          <LinkIcon url={l.url} size={14} />
          <a href={l.url} target="_blank" rel="noreferrer" className="truncate">
            {linkMeta(l.url).label}
          </a>
          <button
            className="icon-btn hover-only"
            onClick={() => update(p.id, { links: p.links.filter((x) => x.id !== l.id) })}
            aria-label="Remove link"
          >
            <X size={12} />
          </button>
        </div>
      ))}
      <form
        className="add-line"
        onSubmit={(e) => {
          e.preventDefault();
          const url = normalizeUrl(v);
          if (url) update(p.id, { links: [...p.links, { id: crypto.randomUUID?.() || String(Date.now()), url }] });
          setV('');
        }}
      >
        <Plus size={13} />
        <input value={v} onChange={(e) => setV(e.target.value)} placeholder="GitHub, demo, Figma URL" />
      </form>
    </div>
  );
}

function RepoField({ p }) {
  const gh = useGitHub();
  const { linkRepo } = useStore();
  const [v, setV] = useState('');
  const g = p.github;

  if (g?.repo)
    return (
      <div className="repo-field">
        <div className="link">
          <Github size={14} />
          <a href={g.url || `https://github.com/${g.repo}`} target="_blank" rel="noreferrer" className="truncate">
            {g.repo}
          </a>
          <button className="icon-btn hover-only" onClick={() => linkRepo(p.id, null)} title="Unlink repo">
            <X size={12} />
          </button>
        </div>
        {g.missing ? (
          <span className="error small">Not found. Private repos need a token.</span>
        ) : g.pushedAt ? (
          <span className="faint small mono">last push {relTime(g.pushedAt)}</span>
        ) : (
          <span className="faint small mono">{gh.syncing ? 'syncing…' : 'not synced yet'}</span>
        )}
      </div>
    );

  if (!gh.connected)
    return (
      <a href="#/github" className="link-btn small">
        Connect GitHub
      </a>
    );

  return (
    <form
      className="add-line"
      onSubmit={(e) => {
        e.preventDefault();
        const repo = parseRepo(v) || v.trim().replace(/^\/+|\/+$/g, '');
        if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return;
        linkRepo(p.id, repo);
        setV('');
        gh.requestSync();
      }}
    >
      <Github size={13} />
      <input value={v} onChange={(e) => setV(e.target.value)} placeholder="Link a repo (owner/name)" list="gh-repos" />
      <datalist id="gh-repos">
        {gh.repos.map((r) => (
          <option key={r.fullName} value={r.fullName} />
        ))}
      </datalist>
    </form>
  );
}

function Activity({ p }) {
  const days = commitDays(p);
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  const cells = [];
  for (let i = 83; i >= 0; i--) {
    const k = localDay(new Date(today.getTime() - i * 86400000).toISOString());
    cells.push({ k, n: days.get(k) || 0 });
  }
  const total = cells.reduce((s, c) => s + c.n, 0);
  const lv = (n) => (n === 0 ? 0 : n < 2 ? 1 : n < 4 ? 2 : n < 7 ? 3 : 4);
  return (
    <div className="activity">
      <div className="heat">
        {cells.map((c) => (
          <span key={c.k} className={`lv${lv(c.n)}`} title={`${c.k}: ${c.n}`} />
        ))}
      </div>
      <span className="faint small mono">{total ? `${total} commits & logs in 12 weeks` : 'quiet for 12 weeks'}</span>
    </div>
  );
}

function Props({ p }) {
  const { setStatus, setProgress, update, remove } = useStore();
  const source = p.reading ? 'the repo' : p.milestones.length > 0 ? 'milestones' : null;
  const auto = source && !p.manualProgress && p.status !== 'shipped';
  const [prog, setProg] = useState(p.progress);
  useEffect(() => setProg(p.progress), [p.progress]);
  const commit = () => prog !== p.progress && setProgress(p.id, prog);
  const idle = idleDays(p);

  return (
    <aside className="props">
      <dl>
        <dt>Status</dt>
        <dd>
          <select
            value={p.status}
            onChange={(e) => setStatus(p.id, e.target.value)}
            className={`sel tone-${STATUS[p.status].tone}`}
          >
            {STATUS_ORDER.map((s) => (
              <option key={s} value={s}>
                {STATUS[s].label}
              </option>
            ))}
          </select>
        </dd>

        <dt>Progress</dt>
        <dd>
          {auto ? (
            <div className="prog">
              <HeatBar value={p.progress} heat={heatOf(p)} />
              <span className="mono">{p.progress}%</span>
            </div>
          ) : (
            <div className="prog">
              <input
                type="range"
                min="0"
                max="100"
                step="5"
                value={prog}
                style={{ '--v': `${prog}%` }}
                onChange={(e) => setProg(Number(e.target.value))}
                onPointerUp={commit}
                onKeyUp={commit}
                onBlur={commit}
                aria-label="Progress"
              />
              <span className="mono">{prog}%</span>
            </div>
          )}
          {source && p.status !== 'shipped' && (
            <button className="link-btn muted small" onClick={() => update(p.id, { manualProgress: auto })}>
              {auto ? `From ${source} · set by hand` : `Set by hand · use ${source}`}
            </button>
          )}
        </dd>

        <dt>Last worked</dt>
        <dd className={cls('mono', ACTIVE.includes(p.status) && idle >= STALE_DAYS && 'warn')}>
          {p.lastWorkedAt ? relTime(p.lastWorkedAt) : 'not yet'}
        </dd>

        <dt>Activity</dt>
        <dd>
          <Activity p={p} />
        </dd>

        <dt>GitHub</dt>
        <dd>
          <RepoField p={p} />
        </dd>

        <dt>Captured</dt>
        <dd className="mono">{fmtDate(p.createdAt, true)}</dd>

        {p.shippedAt && (
          <>
            <dt>Shipped</dt>
            <dd className="mono">{fmtDate(p.shippedAt, true)}</dd>
          </>
        )}

        <dt>Stack</dt>
        <dd>
          <Stack p={p} />
        </dd>

        <dt>Links</dt>
        <dd>
          <Links p={p} />
        </dd>
      </dl>

      <button
        className="link-btn danger small"
        onClick={() => {
          if (confirm(`Delete “${p.name}” and its whole history? Archiving keeps it.`)) {
            remove(p.id);
            navigate(`/${groupOf(p.status)}`);
          }
        }}
      >
        Delete project
      </button>
    </aside>
  );
}

const ASK = {
  paused: ['Pause it', 'It comes back for review in 30 days.'],
  archived: ['Archive it', 'Its history stays in the archive.'],
};

/** Arrived from a reminder email. Confirming here means a mail scanner opening the link changes nothing. */
function EmailAction({ p, to }) {
  const { setStatus } = useStore();
  const toast = useToast();
  if (!Object.hasOwn(ASK, to) || (to === 'archived' && p.status === to)) return null;
  const [label, note] = ASK[to];
  const verb = to === 'paused' && p.status === 'paused' ? 'Keep it paused' : label;
  return (
    <div className="suggest">
      <p>
        {verb}? {note}
      </p>
      <div className="pills">
        <button
          className="pill sm solid"
          onClick={() => {
            setStatus(p.id, to);
            toast(to === 'paused' ? `${p.name} is paused` : `${p.name} archived`);
            navigate(`/p/${p.id}`);
          }}
        >
          {verb}
        </button>
        <button className="pill sm ghost" onClick={() => navigate(`/p/${p.id}`)}>
          Not now
        </button>
      </div>
    </div>
  );
}

/** The project as an object: ore for an idea, a bar that heats up when you work on it, polished once shipped. */
function Hero({ p }) {
  const live = ['planned', 'building', 'paused'].includes(p.status);
  const heat = heatOf(p);
  const items = useMemo(() => [{ name: p.name, heat }], [p.name, heat]);
  const when = p.lastWorkedAt ? relTime(p.lastWorkedAt) : null;
  return (
    <figure className="hero-metal">
      {live ? <Ingots items={items} cols={2.1} turn={0.95} /> : <Piece p={p} size={230} />}
      <figcaption>
        {p.status === 'idea' ? (
          'Raw idea'
        ) : p.status === 'shipped' ? (
          'Finished'
        ) : p.status === 'archived' ? (
          'Gone cold'
        ) : (
          <>
            <b>{p.progress}%</b> {heatWord(heat)}, {when ? `worked on ${when}` : 'not worked on yet'}
          </>
        )}
      </figcaption>
    </figure>
  );
}

export default function ProjectPage({ id, query }) {
  const { projects, update } = useStore();
  const cloud = useCloud();
  const p = projects.find((x) => x.id === id);

  if (!p && cloud.configured && !(cloud.user && cloud.syncedAt))
    return (
      <div className="page">
        {!cloud.ready || cloud.syncing ? (
          <Empty title="Opening your project…" />
        ) : (
          <Empty title="This project isn’t in this browser">
            <a href="#/account">{cloud.user ? 'Check your account' : 'Sign in to open it'}</a>
          </Empty>
        )}
      </div>
    );

  if (!p)
    return (
      <div className="page">
        <Empty title="Project not found">
          It may have been deleted. <a href="#/">Go home</a>
        </Empty>
      </div>
    );

  const group = groupOf(p.status);
  const idle = idleDays(p);
  const ctx = lastContext(p);
  const age = daysSince(p.createdAt);
  const updates = p.timeline.filter((e) => e.type !== 'created').length;

  return (
    <div className="page project">
      <nav className="crumbs">
        <a href={`#/${group}`}>{GROUPS[group].label}</a>
        <ChevronRight size={14} />
        <span className="truncate">{p.name}</span>
      </nav>

      <header className="project-head">
        <div>
          <Inline
            value={p.name}
            onCommit={(t) => update(p.id, { name: t })}
            className="title-input"
            allowEmpty={false}
          />
          <Inline
            value={p.description}
            onCommit={(t) => update(p.id, { description: t })}
            placeholder="One line on what this is and why it should exist"
            className="desc-input"
            multiline
          />
        </div>
        <Hero p={p} />
      </header>

      <Lifecycle p={p} />
      <Suggestion p={p} />
      <EmailAction p={p} to={query.get('do')} />
      <Reading p={p} />

      {ACTIVE.includes(p.status) && idle >= STALE_DAYS && (
        <p className="callout">
          <span className="pulse" />
          <span>
            {workDays(p)} days since you last worked on this.
            {ctx && (
              <>
                {' '}
                You were on <span className="hl">{ctx}</span>. Log one small thing today.
              </>
            )}
          </span>
        </p>
      )}

      <div className="project-grid">
        <div className="project-main">
          {p.status !== 'archived' && <NowPanel p={p} autoLog={query.get('log') === '1'} />}
          <Milestones p={p} />
          <Notes p={p} />
          <section className="block">
            <div className="section-head">
              <h3>History</h3>
              <span className="mono faint small">
                {age === 0 ? 'started today' : `${age} days`} · {updates} updates
              </span>
            </div>
            <Timeline events={p.timeline} />
          </section>
        </div>
        <Props p={p} />
      </div>
    </div>
  );
}
