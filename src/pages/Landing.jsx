import { ArrowRight } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { GitHubSignIn } from '../components/GitHubSignIn';
import Ingots from '../components/Ingots';
import Logo from '../components/Logo';
import { StatusTag } from '../components/ui';
import { useCloud } from '../cloud';
import { isUntouchedSample } from '../lib/seed';
import { cls } from '../lib/util';
import { useStore } from '../store';

const PROJECTS = [
  { name: 'Night Bus', when: 'today', heat: 1, doing: 'You’re on live arrival times.' },
  { name: 'Pantry', when: '4 days', heat: 0.74, doing: 'You were adding barcode scanning.' },
  { name: 'Tidepool', when: '19 days', heat: 0.42, doing: 'You were on offline map tiles.' },
  { name: 'Loom', when: '6 weeks', heat: 0.2, doing: 'You were rewriting the pattern editor.' },
  { name: 'Setlist', when: '4 months', heat: 0, doing: 'You had one bug left before release.' },
];

const COMMITS = ['cache map tiles for offline use', 'fix marker flicker on zoom', 'wip: queue edits while offline'];

function EmailSignIn() {
  const { signIn } = useCloud();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  if (sent)
    return (
      <p className="muted">
        Sign-in link sent to <span className="hl">{sent}</span>.{' '}
        <button className="link-btn" onClick={() => setSent('')}>
          Use a different address
        </button>
      </p>
    );

  return (
    <form
      className="land-email"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setProblem('');
        try {
          await signIn(email.trim());
          setSent(email.trim());
        } catch (err) {
          setProblem(
            err.code === 'email_address_not_authorized'
              ? 'Email links don’t work for this address yet. Sign in with GitHub instead.'
              : err.message,
          );
        }
        setBusy(false);
      }}
    >
      <label className="field">
        <span className="label">Email</span>
        <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
      </label>
      {problem && <p className="error">{problem}</p>}
      <button className="pill" disabled={busy || !email.trim()}>
        {busy ? 'Sending…' : 'Email me a sign-in link'}
      </button>
    </form>
  );
}

/** Adds `in` once the element scrolls into view. */
function useSeen() {
  const ref = useRef(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const o = new IntersectionObserver(([e]) => e.isIntersecting && setSeen(true), { threshold: 0.35 });
    o.observe(ref.current);
    return () => o.disconnect();
  }, []);
  return [ref, seen];
}

function Hearth() {
  const [items, setItems] = useState(PROJECTS);
  const [at, setAt] = useState(2);
  const p = items[at];

  return (
    <figure className="land-hearth">
      <Ingots items={items} selected={at} onSelect={setAt} />
      <figcaption>
        <p aria-live="polite">
          {p.heat === 1 ? (
            <>
              <b>{p.name}</b> is hot{at > 0 && ' again'}. {p.doing}
            </>
          ) : (
            <>
              <b>{p.name}</b> has been quiet for {p.when}. {p.doing}
            </>
          )}
        </p>
        <button
          className="pill"
          disabled={p.heat === 1}
          onClick={() => setItems(items.map((x, i) => (i === at ? { ...x, heat: 1, when: 'today' } : x)))}
        >
          Pick it back up
        </button>
        <p className="small">Example projects. Yours show up after you sign in.</p>
      </figcaption>
    </figure>
  );
}

function Readout() {
  const [ref, seen] = useSeen();
  return (
    <div ref={ref} className={cls('land-read', seen && 'in')}>
      <ul className="mono" aria-label="Your commits">
        {COMMITS.map((c, i) => (
          <li key={c} style={{ '--i': i }}>
            {c}
          </li>
        ))}
      </ul>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {[16, 50, 84].map((y, i) => (
          <g key={y} style={{ '--i': i }}>
            <path d={`M0 ${y} C 55 ${y}, 45 50, 100 50`} />
            <path className="spark" pathLength="100" d={`M0 ${y} C 55 ${y}, 45 50, 100 50`} />
          </g>
        ))}
      </svg>
      <div className="land-card" aria-label="What Forge shows">
        <div className="land-card-top">
          <span>Tidepool</span>
          <StatusTag status="building" />
        </div>
        <p className="land-pct">60%</p>
        <div className="land-bar">
          <i />
        </div>
        <p className="land-next">
          <ArrowRight size={16} /> Next: finish the sync queue
        </p>
      </div>
    </div>
  );
}

export default function Landing() {
  const { error } = useCloud();
  const { projects } = useStore();
  const [byEmail, setByEmail] = useState(false);
  const mine = projects.filter((p) => !isUntouchedSample(p)).length;

  return (
    <main className="land">
      <header className="land-brand">
        <Logo size={32} />
      </header>

      <section className="land-hero">
        <h1>
          Side projects go cold. <em>Forge keeps them hot.</em>
        </h1>
        <p className="land-lede">It watches your GitHub, spots what’s gone quiet, and shows you where you left off.</p>
        <div className="land-cta">
          <GitHubSignIn />
          {error && <p className="error">{error}</p>}
          {mine > 0 && (
            <p className="faint small">
              {mine === 1 ? 'The project' : `The ${mine} projects`} you made in this browser will move into your account.
            </p>
          )}
        </div>
        <Hearth />
      </section>

      <section className="land-how">
        <h2>
          You just commit. <em>It keeps track.</em>
        </h2>
        <Readout />
      </section>

      <section className="land-end">
        <h2>
          What did you leave <em>unfinished?</em>
        </h2>
        <div className="land-cta">
          <GitHubSignIn />
          {byEmail ? (
            <EmailSignIn />
          ) : (
            <button className="link-btn muted small" onClick={() => setByEmail(true)}>
              or use an email link
            </button>
          )}
        </div>
        <p className="land-fine">
          Only you see your projects, and Forge can’t change anything on GitHub. For repos you track, excerpts of
          commits, code and README go to Groq’s AI. Keys and passwords Forge recognises are removed first.
        </p>
      </section>
    </main>
  );
}
