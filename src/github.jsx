import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { gatherEvidence } from './lib/evidence';
import { nextReading, readerContext } from './lib/reading';
import { GitHubError, adoptsSignIn, collect, getRate, listRepos, whoami } from './lib/github';
import { takeGitHubToken, useCloud } from './cloud';
import { useStore, useToast } from './store';
import { nowISO } from './lib/util';

// Kept apart from project data so backups never contain the token.
const KEY = 'forge:github';
const READ_GAP_MS = 65 * 1000; // the AI's free plan allows about one repo a minute
const READ_RETRY_MS = 60 * 60 * 1000; // after a failure
const AUTO_SYNC_MS = 30 * 60 * 1000;
const CHECK_MS = 5 * 60 * 1000;
const GITHUB_RESERVE = 20; // requests kept for things you ask for yourself
const NO_REPOS = [];

/** When GitHub's hourly allowance refills, if it is nearly gone. */
const githubLowUntil = () => {
  const r = getRate();
  return r && r.remaining < GITHUB_RESERVE && r.reset > Date.now() ? r.reset : 0;
};
const Ctx = createContext(null);

function load() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || {};
  } catch {
    return {};
  }
}

export function GitHubProvider({ children }) {
  const { projects, githubSync, importRepo, applyReading } = useStore();
  const toast = useToast();
  const { settings, saveSettings, saveServerToken, signOuts, user, syncedAt, readRepo } = useCloud();
  const [cfg, setCfg] = useState(load);
  const repos = cfg.repos || NO_REPOS;
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(0);
  const [reading, setReading] = useState(null); // id of the project being read
  const [readError, setReadError] = useState('');
  const readBusy = useRef(false);
  const triedAt = useRef(0);
  const [unreadable, setUnreadable] = useState([]); // repos with nothing to read, so they don't hold up the rest
  const readAfter = cfg.readAfter || 0;

  const cfgRef = useRef(cfg);
  const projectsRef = useRef(projects);
  const busy = useRef(false);
  cfgRef.current = cfg;
  projectsRef.current = projects;

  const save = useCallback((c) => {
    cfgRef.current = c;
    setCfg(c);
    try {
      if (c.username) localStorage.setItem(KEY, JSON.stringify(c));
      else localStorage.removeItem(KEY);
    } catch {
      /* storage blocked */
    }
  }, []);

  const sync = useCallback(
    async ({ announce } = {}) => {
      const c = cfgRef.current;
      if (!c.username || busy.current) return;
      busy.current = true;
      triedAt.current = Date.now();
      setSyncing(true);
      setError('');
      try {
        const { repos: list, updates } = await collect(c, projectsRef.current);
        if (updates.length) githubSync(updates);
        save({ ...cfgRef.current, repos: list, lastSyncAt: nowISO() });
        if (announce) toast(`Synced ${updates.length} linked ${updates.length === 1 ? 'repo' : 'repos'}`);
      } catch (e) {
        setError(e instanceof GitHubError ? e.message : 'Sync failed.');
      } finally {
        busy.current = false;
        setSyncing(false);
      }
    },
    [githubSync, save, toast],
  );

  const read = useCallback(
    async (id, { auto = false } = {}) => {
      const p = projectsRef.current.find((x) => x.id === id);
      if (!p?.github?.repo || readBusy.current) return;
      readBusy.current = true;
      setReading(id);
      setReadError('');
      // Kept in this browser, so reloading the page doesn't start the queue over.
      const pause = (ms) => save({ ...cfgRef.current, readAfter: Date.now() + ms });
      try {
        const low = githubLowUntil();
        if (auto && low) return pause(low - Date.now());
        const evidence = await gatherEvidence(p, cfgRef.current.token);
        if (!evidence) {
          setUnreadable((x) => [...x, `${id}:${p.github.pushedAt}`]);
          if (!auto) setReadError(`${p.github.repo} has no commits to read yet.`);
          return undefined;
        }
        const { text, ...facts } = evidence;
        const result = await readRepo({ project: readerContext(p), evidence: text, auto });
        applyReading(id, { ...result, ...facts, repo: p.github.repo, pushedAt: p.github.pushedAt });
        pause(READ_GAP_MS);
      } catch (e) {
        pause(e.retryAfter ? (e.retryAfter + 2) * 1000 : READ_RETRY_MS);
        setReadError(e.message);
      } finally {
        readBusy.current = false;
        setReading(null);
      }
      return undefined;
    },
    [readRepo, applyReading, save],
  );

  // When a repo has new work and the session is over, have it read. One at a time; finishing one re-runs this for the next.
  useEffect(() => {
    if (!user || !syncedAt || !cfg.username || syncing || reading) return undefined;
    const next = nextReading(projects.filter((p) => !unreadable.includes(`${p.id}:${p.github?.pushedAt}`)));
    if (!next) return undefined;
    const t = setTimeout(() => read(next.p.id, { auto: true }), Math.max(0, next.at - Date.now(), readAfter - Date.now()));
    return () => clearTimeout(t);
  }, [projects, user, syncedAt, cfg.username, syncing, reading, read, readAfter, unreadable]);

  // Keep Forge current without asking, while it is on screen. One request, plus a few per repo with new pushes.
  useEffect(() => {
    const maybe = () => {
      const c = cfgRef.current;
      if (!c.username || document.hidden || githubLowUntil()) return;
      const last = Math.max(triedAt.current, c.lastSyncAt ? new Date(c.lastSyncAt).getTime() : 0);
      if ((!c.repos && !triedAt.current) || Date.now() - last > AUTO_SYNC_MS) sync();
    };
    maybe();
    const t = setInterval(maybe, CHECK_MS);
    window.addEventListener('focus', maybe);
    return () => {
      clearInterval(t);
      window.removeEventListener('focus', maybe);
    };
  }, [sync]);

  // After an import, sync once the new projects are in state.
  useEffect(() => {
    if (pending) sync();
  }, [pending, sync]);

  const connect = useCallback(
    async (username, token, via = 'token') => {
      setError('');
      setSyncing(true);
      try {
        let login = username.trim().replace(/^@/, '');
        if (token) {
          const me = await whoami(token.trim());
          if (!me) throw new GitHubError('That token didn’t work.', 401);
          login = me.login;
        } else {
          await listRepos({ username: login });
        }
        save({ username: login, token: token.trim(), via: token ? via : '', lastSyncAt: null });
        saveSettings({ github_username: login });
        setSyncing(false);
        await sync();
        return true;
      } catch (e) {
        setError(e instanceof GitHubError ? e.message : 'Couldn’t connect.');
        setSyncing(false);
        return false;
      }
    },
    [save, sync, saveSettings],
  );

  const disconnect = useCallback(() => {
    save({});
    setError('');
    saveSettings({ github_username: null });
    if (settings?.github_token_saved) saveServerToken('').catch(() => {});
  }, [save, saveSettings, saveServerToken, settings]);

  // Carry the connection between this browser and the account, whichever has it.
  const linkedFor = useRef(null);
  useEffect(() => {
    if (!settings || linkedFor.current === settings.user_id) return;
    linkedFor.current = settings.user_id;
    const mine = cfgRef.current.username;
    const login = user?.user_metadata?.user_name;
    const token = takeGitHubToken();
    if (token && login && adoptsSignIn(login, cfgRef.current, settings.github_username)) {
      connect(login, token, 'signin');
      return;
    }
    if (mine && !settings.github_username) saveSettings({ github_username: mine });
    else if (!mine && settings.github_username) connect(settings.github_username, '');
  }, [settings, user, saveSettings, connect]);

  useEffect(() => {
    if (!signOuts) return;
    linkedFor.current = null;
    save({});
  }, [signOuts, save]);

  const importRepos = useCallback(
    (list) => {
      const made = list.map((r) => importRepo(r));
      setPending((n) => n + 1);
      return made;
    },
    [importRepo],
  );

  const value = useMemo(
    () => ({
      connected: Boolean(cfg.username),
      username: cfg.username,
      token: cfg.token || '',
      seesPrivate: Boolean(cfg.token) && cfg.via !== 'signin',
      lastSyncAt: cfg.lastSyncAt,
      repos,
      syncing,
      error,
      rate: getRate(),
      sync,
      connect,
      disconnect,
      importRepos,
      reading,
      readError,
      readAfter,
      read,
      requestSync: () => setPending((n) => n + 1),
    }),
    [cfg, repos, syncing, error, sync, connect, disconnect, importRepos, reading, readError, readAfter, read],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export const useGitHub = () => useContext(Ctx);
