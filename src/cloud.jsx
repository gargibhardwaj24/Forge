import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { syncOnce } from './lib/cloudsync';
import { SUPABASE_KEY as KEY, SUPABASE_URL as URL_, hasAccounts as configured } from './lib/config';
import { isUntouchedSample } from './lib/seed';
import { nowISO } from './lib/util';
import { useStore, useToast } from './store';

const POLL_MS = 5 * 60 * 1000;
const Ctx = createContext(null);

const STARTED = 'forge:signing-in';

// Read what a sign-in came back with before the router or Supabase clears it. Failures can be in either place.
const back = new URLSearchParams(window.location.hash.slice(1));
const linkError =
  back.get('error_description') || new URLSearchParams(window.location.search).get('error_description');
// Only trust a GitHub token if this browser started the sign-in, so a crafted link can't plant one.
let githubToken = '';
try {
  if (sessionStorage.getItem(STARTED)) githubToken = back.get('provider_token') || '';
  sessionStorage.removeItem(STARTED);
} catch {
  /* storage blocked */
}
// With no saved session and no sign-in to finish, there is nothing to wait for: show the landing page at once.
const maybeSignedIn = () => {
  if (back.has('access_token')) return true;
  try {
    return Object.keys(localStorage).some((k) => /^sb-.+-auth-token/.test(k));
  } catch {
    return false;
  }
};
if (linkError && window.location.search) window.history.replaceState(null, '', window.location.pathname);

/** Someone went to GitHub and came back without signing in. */
// eslint-disable-next-line react-refresh/only-export-components
export const forgetSignIn = () => {
  try {
    sessionStorage.removeItem(STARTED);
  } catch {
    /* storage blocked */
  }
};

/** The token from a GitHub sign-in that just finished. Handed out once, so disconnecting later sticks. */
// eslint-disable-next-line react-refresh/only-export-components
export const takeGitHubToken = () => {
  const t = githubToken;
  githubToken = '';
  return t;
};

let clientPromise;
const getClient = () =>
  (clientPromise ||= import('@supabase/supabase-js').then(({ createClient }) =>
    // Implicit flow: the sign-in link also works when it opens in another browser, and needs no custom email template.
    createClient(URL_, KEY, { auth: { flowType: 'implicit', detectSessionInUrl: true } }),
  ));

const must = ({ data, error }) => {
  if (error) throw error;
  return data;
};

function remoteFor(sb, userId) {
  const table = () => sb.from('forge_projects');
  return {
    async list() {
      const rows = [];
      for (let from = 0; ; from += 500) {
        const page = must(await table().select('id,data,rev,deleted').eq('user_id', userId).order('id').range(from, from + 499));
        rows.push(...page);
        if (page.length < 500) return rows;
      }
    },
    async insert(id, data) {
      const { data: rows, error } = await table().insert({ user_id: userId, id, data }).select('rev');
      if (error?.code === '23505') return null;
      if (error) throw error;
      return rows[0].rev;
    },
    async update(id, rev, patch) {
      const rows = must(await table().update(patch).eq('user_id', userId).eq('id', id).eq('rev', rev).select('rev'));
      return rows[0]?.rev ?? null;
    },
  };
}

export function CloudProvider({ children }) {
  const { state, cloudApply, replace } = useStore();
  const toast = useToast();
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(() => !configured || !maybeSignedIn());
  const [settings, setSettings] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const [syncedAt, setSyncedAt] = useState(null);
  const [error, setError] = useState(linkError || '');
  const [signOuts, setSignOuts] = useState(0);

  const stateRef = useRef(state);
  stateRef.current = state;
  const running = useRef(null);
  const again = useRef(false);

  useEffect(() => {
    if (!configured) return undefined;
    let sub;
    let gone = false;
    getClient().then(async (sb) => {
      const { data } = await sb.auth.getSession();
      if (gone) return;
      setUser(data.session?.user ?? null);
      setReady(true);
      sub = sb.auth.onAuthStateChange((_e, session) =>
        setUser((u) => (u?.id === session?.user?.id ? u : (session?.user ?? null))),
      ).data.subscription;
    });
    return () => {
      gone = true;
      sub?.unsubscribe();
    };
  }, []);

  const userId = user?.id;

  /** Resolves true once everything local is saved. Overlapping calls share one run plus one follow-up. */
  const sync = useCallback(() => {
    if (!userId) return Promise.resolve(false);
    if (running.current) {
      again.current = true;
      return running.current;
    }
    const run = async () => {
      setSyncing(true);
      try {
        const sb = await getClient();
        do {
          again.current = false;
          let { projects, base } = stateRef.current;
          if (base && base.userId !== userId) {
            // This browser holds someone else's account: set it aside, never mix the two.
            localStorage.setItem(`forge:stash:${base.userId}`, JSON.stringify({ projects }));
            projects.forEach((p) => cloudApply({ userId, rows: {} }, [{ id: p.id, from: p, to: null }]));
            projects = [];
            base = null;
          }
          const samples = base ? [] : projects.filter(isUntouchedSample);
          const kept = projects.filter((p) => !samples.includes(p));
          const { base: rows, changes } = await syncOnce({
            projects: kept,
            base: base?.rows || {},
            remote: remoteFor(sb, userId),
          });
          cloudApply({ userId, rows }, [...changes, ...samples.map((p) => ({ id: p.id, from: p, to: null }))]);
          await new Promise((r) => setTimeout(r, 0));
        } while (again.current);
        setSyncedAt(nowISO());
        setError('');
        return true;
      } catch (e) {
        setError(e.message || 'Couldn’t save to your account.');
        return false;
      } finally {
        running.current = null;
        setSyncing(false);
      }
    };
    running.current = run();
    return running.current;
  }, [userId, cloudApply]);

  // On sign-in, when you return to the tab, and every few minutes while it is open.
  useEffect(() => {
    if (!userId) return undefined;
    sync();
    const visible = () => document.visibilityState === 'visible' && sync();
    const timer = setInterval(visible, POLL_MS);
    window.addEventListener('focus', visible);
    window.addEventListener('online', visible);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', visible);
      window.removeEventListener('online', visible);
    };
  }, [userId, sync]);

  // Shortly after an edit. Applying sync results also changes projects, so skip when all match the base.
  useEffect(() => {
    if (!userId || state.base?.userId !== userId) return undefined;
    const rows = state.base.rows;
    const dirty =
      state.projects.some((p) => rows[p.id]?.data !== p) || Object.keys(rows).length !== state.projects.length;
    if (!dirty) return undefined;
    const t = setTimeout(sync, 1200);
    return () => clearTimeout(t);
  }, [state, userId, sync]);

  const loadSettings = useCallback(async () => {
    const sb = await getClient();
    const row = must(await sb.from('forge_settings').select('*').eq('user_id', userId).maybeSingle());
    return row;
  }, [userId]);

  const saveSettings = useCallback(
    async (patch) => {
      if (!userId) return false;
      try {
        const sb = await getClient();
        const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        setSettings(
          must(await sb.from('forge_settings').upsert({ user_id: userId, timezone, ...patch }).select('*').single()),
        );
        return true;
      } catch (e) {
        setError(e.message);
        return false;
      }
    },
    [userId],
  );

  useEffect(() => {
    setSettings(null);
    if (!userId) return;
    loadSettings()
      .then((row) => (row ? setSettings(row) : saveSettings({})))
      .catch((e) => setError(e.message));
  }, [userId, loadSettings, saveSettings]);

  const signIn = useCallback(async (email) => {
    const sb = await getClient();
    const { error: e } = await sb.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: window.location.origin + window.location.pathname },
    });
    if (e) throw e;
  }, []);

  const signInWithGitHub = useCallback(async () => {
    // Supabase shows a bare error page if GitHub sign-in is off, so check before leaving Forge.
    let on;
    try {
      const res = await fetch(`${URL_}/auth/v1/settings`, { headers: { apikey: KEY } });
      on = (await res.json()).external?.github;
    } catch {
      throw new Error('Couldn’t reach the sign-in server. Check your connection.');
    }
    if (!on) throw new Error('GitHub sign-in isn’t switched on yet (see SETUP.md).');
    const sb = await getClient();
    try {
      sessionStorage.setItem(STARTED, '1');
    } catch {
      /* storage blocked: you can still connect GitHub by hand */
    }
    const { error: e } = await sb.auth.signInWithOAuth({
      provider: 'github',
      options: { redirectTo: window.location.origin + window.location.pathname },
    });
    if (e) throw e;
  }, []);

  const saveServerToken = useCallback(
    async (token) => {
      const sb = await getClient();
      const { error: e } = await sb.rpc('forge_set_github_token', { new_token: token || null });
      if (e) throw e;
      setSettings(await loadSettings());
    },
    [loadSettings],
  );

  /** Asks the server to have the AI judge one repo. */
  const readRepo = useCallback(async (body) => {
    const sb = await getClient();
    const { data, error: e } = await sb.functions.invoke('forge-read', { body });
    if (!e) return data.reading;
    if (e.context?.status === 404) throw new Error('The repo reader isn’t set up yet (see SETUP.md).');
    const detail = await e.context?.json?.().catch(() => null);
    throw Object.assign(new Error(detail?.error || 'Couldn’t reach the repo reader. It may not be set up yet (see SETUP.md).'), {
      retryAfter: detail?.retryAfter,
    });
  }, []);

  const signOut = useCallback(async () => {
    if (!(await sync())) {
      toast('Not signed out: your latest changes couldn’t be saved yet');
      return;
    }
    const sb = await getClient();
    await sb.auth.signOut({ scope: 'local' });
    setUser(null);
    setSyncedAt(null);
    setSignOuts((n) => n + 1);
    replace({ projects: [] }, { forgetAccount: true });
  }, [sync, replace, toast]);

  const value = useMemo(
    () => ({
      configured, ready, user, settings, syncing, syncedAt, error, signOuts,
      sync, signIn, signInWithGitHub, signOut, saveSettings, saveServerToken, readRepo,
    }),
    [ready, user, settings, syncing, syncedAt, error, signOuts, sync, signIn, signInWithGitHub, signOut, saveSettings, saveServerToken, readRepo],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export const useCloud = () => useContext(Ctx);
