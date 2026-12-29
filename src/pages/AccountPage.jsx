import { useState } from 'react';
import { useCloud } from '../cloud';
import { useGitHub } from '../github';
import { useToast } from '../store';
import { setTheme, useTheme } from '../lib/theme';
import { cls, relTime } from '../lib/util';

function PrivateRepos() {
  const { settings, saveServerToken } = useCloud();
  const gh = useGitHub();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const saved = settings.github_token_saved;

  const run = async (token, done) => {
    setBusy(true);
    try {
      await saveServerToken(token);
      toast(done);
    } catch (e) {
      toast(e.message);
    }
    setBusy(false);
  };

  if (saved)
    return (
      <button className="link-btn" disabled={busy} onClick={() => run('', 'Token removed from your account')}>
        Remove the saved token
      </button>
    );
  return (
    <>
      {gh.token && (
        <button className="link-btn" disabled={busy} onClick={() => run(gh.token, 'Token saved for the daily check')}>
          Save my GitHub access for the daily check
        </button>
      )}
      {!gh.seesPrivate && (
        <span className="faint">
          Public repos only. Reconnect with a token on the <a href="#/github" className="u">GitHub page</a> to include
          private ones.
        </span>
      )}
    </>
  );
}

function Appearance() {
  const theme = useTheme();
  return (
    <dl className="settings">
      <dt>Theme</dt>
      <dd>
        <div className="themes" role="group" aria-label="Theme">
          {['dark', 'light'].map((t) => (
            <button key={t} className={cls('theme-pick', t)} aria-pressed={theme === t} onClick={() => setTheme(t)}>
              <span>
                <i />
                <i />
                <i />
              </span>
              {t === 'dark' ? 'Dark' : 'Light'}
            </button>
          ))}
        </div>
        <span className="faint">Saved in this browser.</span>
      </dd>
    </dl>
  );
}

export default function AccountPage() {
  const cloud = useCloud();
  const gh = useGitHub();
  const { user, settings } = cloud;

  return (
    <div className="page">
      <header className="list-head">
        <h1>
          Account <em>& reminders</em>
        </h1>
        <p className="lede">Your projects on every device, and a nudge when one goes quiet.</p>
      </header>

      {!cloud.configured ? (
        <p className="muted gh-connect">
          Forge isn’t connected to a database yet, so everything is saved in this browser only. The steps are in
          SETUP.md in the project folder.
        </p>
      ) : (
        <>
          <div className="gh-status">
            <span>
              Signed in as <span className="hl">{user.email || `@${user.user_metadata?.user_name}`}</span>
              <span className="faint">
                {' '}
                · {cloud.syncing ? 'saving…' : cloud.syncedAt ? `saved ${relTime(cloud.syncedAt)}` : 'not saved yet'}
              </span>
            </span>
            <div className="pills">
              <button className="pill sm" onClick={cloud.sync} disabled={cloud.syncing}>
                Sync now
              </button>
              <button className="pill sm ghost" onClick={cloud.signOut}>
                Sign out
              </button>
            </div>
          </div>
          {cloud.error && <p className="error">{cloud.error}</p>}

          {settings && (
            <dl className="settings">
              <dt>Weekly email</dt>
              <dd>
                <label className="toggle">
                  <input
                    type="checkbox"
                    checked={settings.email_enabled}
                    onChange={(e) => cloud.saveSettings({ email_enabled: e.target.checked })}
                  />
                  Email me when a project goes quiet
                </label>
                <span className="faint">
                  At most once a week, and never when there’s nothing to say.{' '}
                  {settings.last_digest_at && `Last one ${relTime(settings.last_digest_at)}.`}
                </span>
              </dd>
              <dt>Daily GitHub check</dt>
              <dd>
                {settings.github_username ? (
                  <>
                    <span>
                      @{settings.github_username},{' '}
                      {settings.last_github_sync_at ? `checked ${relTime(settings.last_github_sync_at)}` : 'not run yet'}
                    </span>
                    <PrivateRepos />
                    <span className="faint">
                      A saved token can only be read by the daily check, not by the app.
                    </span>
                  </>
                ) : (
                  <a href="#/github" className="link-btn">
                    {gh.connected ? 'Finish connecting GitHub' : 'Connect GitHub'}
                  </a>
                )}
              </dd>
            </dl>
          )}
        </>
      )}
      <Appearance />
    </div>
  );
}
