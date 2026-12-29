import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useState } from 'react';
import { hasAccounts } from './lib/config';
import { STATUS } from './lib/constants';
import { seed } from './lib/seed';
import { applyGitHub } from './lib/github';
import { applyReading } from './lib/reading';
import { applyChanges } from './lib/cloudsync';
import { DAY, daysSince, nowISO, uid, withProgress } from './lib/util';

const KEY = 'forge:v1';
const StoreCtx = createContext(null);
const ToastCtx = createContext(() => {});

function init() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw);
      if (Array.isArray(s.projects)) return { ...s, projects: s.projects.map(withProgress) };
    }
  } catch {
    /* fall through to sample data */
  }
  // Samples are only for running without accounts; a new account starts with your own projects.
  // No sync base here on purpose: a wiped browser must not look like "deleted everything" to the account.
  return { projects: hasAccounts ? [] : seed().map(withProgress) };
}

const ev = (type, text = '', meta) => ({ id: uid(), at: nowISO(), type, text, ...(meta ? { meta } : {}) });

export function newProject({ name, description = '', status = 'idea' }) {
  const t = nowISO();
  return {
    id: uid(),
    name: name.trim(),
    description,
    status,
    progress: 0,
    stack: [],
    links: [],
    currentFocus: '',
    nextAction: '',
    milestones: [],
    notes: '',
    createdAt: t,
    lastWorkedAt: null,
    reviewedAt: t,
    snoozedUntil: null,
    shippedAt: null,
    timeline: [ev('created', status === 'idea' ? 'Idea captured' : 'Project created')],
  };
}

const mod = (state, id, fn) => ({ ...state, projects: state.projects.map((p) => (p.id === id ? withProgress(fn(p)) : p)) });
const withEv = (p, e, patch = {}) => ({ ...p, ...patch, timeline: [e, ...p.timeline] });

function reducer(state, a) {
  const t = nowISO();
  switch (a.type) {
    case 'add':
      return { ...state, projects: [a.project, ...state.projects] };
    case 'update':
      return mod(state, a.id, (p) => ({ ...p, ...a.patch, ...('nextAction' in a.patch ? { nextSetAt: t } : {}) }));
    case 'status':
      return mod(state, a.id, (p) => {
        if (p.status === a.status)
          return withEv(p, ev('review', a.note || `Reviewed, kept ${STATUS[p.status].label.toLowerCase()}`), {
            reviewedAt: t,
          });
        const patch = { status: a.status, reviewedAt: t, snoozedUntil: null };
        if (a.status === 'building') patch.lastWorkedAt = t;
        if (a.status === 'shipped') Object.assign(patch, { progress: 100, shippedAt: t });
        return withEv(p, ev('status', a.note || '', { from: p.status, to: a.status }), patch);
      });
    case 'log':
      return mod(state, a.id, (p) => withEv(p, ev('log', a.text), { lastWorkedAt: t }));
    case 'focus':
      return mod(state, a.id, (p) => {
        if (a.text === p.currentFocus) return p;
        if (!a.text) return { ...p, currentFocus: '' };
        return withEv(p, ev('focus', a.text), { currentFocus: a.text, lastWorkedAt: t });
      });
    case 'nextDone':
      return mod(state, a.id, (p) =>
        p.nextAction ? withEv(p, ev('done', p.nextAction), { nextAction: '', lastWorkedAt: t }) : p,
      );
    case 'progress':
      return mod(state, a.id, (p) => {
        const to = a.value;
        if (to === p.progress) return p;
        const last = p.timeline[0];
        // Merge slider fiddling within 30 minutes into one entry.
        if (last?.type === 'progress' && Date.now() - new Date(last.at).getTime() < 30 * 60000) {
          const rest = p.timeline.slice(1);
          const timeline =
            last.meta.from === to ? rest : [{ ...last, at: t, meta: { from: last.meta.from, to } }, ...rest];
          return { ...p, progress: to, lastWorkedAt: t, timeline };
        }
        return withEv(p, ev('progress', '', { from: p.progress, to }), { progress: to, lastWorkedAt: t });
      });
    case 'milestone/add':
      return mod(state, a.id, (p) => ({
        ...p,
        milestones: [...p.milestones, { id: uid(), title: a.title, done: false, doneAt: null }],
      }));
    case 'milestone/toggle':
      return mod(state, a.id, (p) => {
        const m = p.milestones.find((x) => x.id === a.mid);
        if (!m) return p;
        const done = !m.done;
        const milestones = p.milestones.map((x) => (x.id === a.mid ? { ...x, done, doneAt: done ? t : null } : x));
        return done ? withEv(p, ev('milestone', m.title), { milestones, lastWorkedAt: t }) : { ...p, milestones };
      });
    case 'milestone/remove':
      return mod(state, a.id, (p) => {
        const m = p.milestones.find((x) => x.id === a.mid);
        if (!m) return p;
        // Remembered, so the AI doesn't bring it back.
        const removedMilestones = [...(p.removedMilestones || []), m.title].slice(-30);
        return { ...p, removedMilestones, milestones: p.milestones.filter((x) => x.id !== a.mid) };
      });
    case 'reading':
      return mod(state, a.id, (p) => applyReading(p, a.reading, t));
    case 'github/sync': {
      const byId = new Map(a.updates.map((u) => [u.id, u]));
      return {
        ...state,
        projects: state.projects.map((p) => (byId.has(p.id) ? applyGitHub(p, byId.get(p.id), t) : p)),
      };
    }
    case 'draft/dismiss':
      return mod(state, a.id, (p) => ({ ...p, dismissedDrafts: { ...p.dismissedDrafts, [a.field]: a.text } }));
    case 'github/link':
      return mod(state, a.id, (p) => ({ ...p, reading: null, github: { repo: a.repo || null } }));
    case 'github/dismiss':
      return mod(state, a.id, (p) =>
        p.github ? { ...p, github: { ...p.github, dismissed: p.github.suggestion?.key || null, suggestion: null } } : p,
      );
    case 'snooze':
      return mod(state, a.id, (p) => ({ ...p, snoozedUntil: new Date(Date.now() + DAY).toISOString() }));
    case 'delete':
      return { ...state, projects: state.projects.filter((p) => p.id !== a.id) };
    case 'cloud/apply':
      return { ...state, base: a.base, projects: applyChanges(state.projects, a.changes) };
    case 'replace':
      return { projects: a.state.projects.map(withProgress), base: a.forgetAccount ? undefined : state.base };
    default:
      return state;
  }
}

export function StoreProvider({ children }) {
  const [state, dispatch] = useReducer(reducer, undefined, init);
  const [toasts, setToasts] = useState([]);

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      /* storage full or blocked */
    }
  }, [state]);

  const toast = useCallback((text, action) => {
    const id = uid();
    setToasts((ts) => [...ts, { id, text, action }]);
    setTimeout(() => setToasts((ts) => ts.filter((x) => x.id !== id)), 4200);
  }, []);

  const api = useMemo(
    () => ({
      add: (data) => {
        const p = newProject(data);
        dispatch({ type: 'add', project: p });
        return p;
      },
      update: (id, patch) => dispatch({ type: 'update', id, patch }),
      setStatus: (id, status, note) => dispatch({ type: 'status', id, status, note }),
      log: (id, text) => dispatch({ type: 'log', id, text }),
      setFocus: (id, text) => dispatch({ type: 'focus', id, text }),
      dismissDraft: (id, field, text) => dispatch({ type: 'draft/dismiss', id, field, text }),
      nextDone: (id) => dispatch({ type: 'nextDone', id }),
      setProgress: (id, value) => dispatch({ type: 'progress', id, value }),
      addMilestone: (id, title) => dispatch({ type: 'milestone/add', id, title }),
      toggleMilestone: (id, mid) => dispatch({ type: 'milestone/toggle', id, mid }),
      removeMilestone: (id, mid) => dispatch({ type: 'milestone/remove', id, mid }),
      snooze: (id) => dispatch({ type: 'snooze', id }),
      githubSync: (updates) => dispatch({ type: 'github/sync', updates }),
      applyReading: (id, reading) => dispatch({ type: 'reading', id, reading }),
      linkRepo: (id, repo) => dispatch({ type: 'github/link', id, repo }),
      dismissSuggestion: (id) => dispatch({ type: 'github/dismiss', id }),
      importRepo: (repo) => {
        const recent = daysSince(repo.pushedAt) <= 14;
        const p = newProject({ name: repo.name, description: repo.description, status: recent ? 'building' : 'paused' });
        Object.assign(p, {
          stack: repo.language ? [repo.language] : [],
          links: [{ id: uid(), url: repo.url }, ...(repo.homepage ? [{ id: uid(), url: repo.homepage }] : [])],
          github: { repo: repo.fullName },
          createdAt: repo.createdAt,
          timeline: [{ ...p.timeline[0], at: repo.createdAt, text: 'Repo created on GitHub' }],
        });
        dispatch({ type: 'add', project: p });
        return p;
      },
      remove: (id) => dispatch({ type: 'delete', id }),
      replace: (s, { forgetAccount = false } = {}) => dispatch({ type: 'replace', state: s, forgetAccount }),
      cloudApply: (base, changes) => dispatch({ type: 'cloud/apply', base, changes }),
      resetSample: () => dispatch({ type: 'replace', state: { projects: seed().map(withProgress) } }),
    }),
    [],
  );

  const value = useMemo(() => ({ ...api, projects: state.projects, state }), [api, state]);

  return (
    <StoreCtx.Provider value={value}>
      <ToastCtx.Provider value={toast}>
        {children}
        <div className="toasts" role="status">
          {toasts.map((t) => (
            <div key={t.id} className="toast">
              <span>{t.text}</span>
              {t.action && (
                <button
                  className="toast-action"
                  onClick={() => {
                    t.action.run();
                    setToasts((ts) => ts.filter((x) => x.id !== t.id));
                  }}
                >
                  {t.action.label}
                </button>
              )}
            </div>
          ))}
        </div>
      </ToastCtx.Provider>
    </StoreCtx.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export const useStore = () => useContext(StoreCtx);
// eslint-disable-next-line react-refresh/only-export-components
export const useToast = () => useContext(ToastCtx);
