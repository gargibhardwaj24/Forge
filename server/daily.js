import { applyGitHub, collect } from '../src/lib/github';
import { merge3, same } from '../src/lib/merge';
import { DAY, withProgress } from '../src/lib/util';
import { buildDigest } from './digest';

// Slightly under a week, so a daily job that runs a few minutes early doesn't slip to day eight.
const DIGEST_EVERY = 6.5 * DAY;
const GIVE_UP_WAITING = 10 * DAY;
const ago = (iso) => (iso ? Date.now() - new Date(iso).getTime() : Infinity);
const ignoringSyncTime = (p) => ({ ...p, github: { ...p.github, syncedAt: null } });

async function syncGitHub(db, user, rows) {
  const token = user.github_token_saved ? await db.token(user.user_id) : '';
  const { updates } = await collect({ username: user.github_username, token }, rows.map((r) => r.data));
  const byId = new Map(updates.map((u) => [u.id, u]));
  const now = new Date().toISOString();

  for (const row of rows) {
    const u = byId.get(row.data.id);
    if (!u) continue;
    const next = withProgress(applyGitHub(row.data, u, now, user.timezone));
    if (same(ignoringSyncTime(next), ignoringSyncTime(row.data))) continue;
    const before = row.data;
    let target = next;
    let rev = row.rev;
    for (let i = 0; i < 4; i++) {
      if (await db.updateProject(user.user_id, row.id, rev, target)) {
        row.data = target;
        break;
      }
      // Edited in the app meanwhile: fold our findings into that version.
      const fresh = await db.project(user.user_id, row.id);
      if (!fresh || fresh.deleted) {
        row.gone = true;
        break;
      }
      target = merge3(before, fresh.data, next);
      rev = fresh.rev;
      row.data = fresh.data;
    }
  }
  await db.updateSettings(user.user_id, { last_github_sync_at: now });
}

async function runUser({ db, sendEmail, appUrl, force }, user) {
  const result = { github: 'off', email: 'off' };
  let rows = await db.projects(user.user_id);

  if (user.github_username) {
    try {
      await syncGitHub(db, user, rows);
      rows = rows.filter((r) => !r.gone);
      result.github = 'ok';
    } catch (e) {
      result.github = `failed: ${e.message}`;
    }
  }

  if (!user.email_enabled) return result;
  const last = user.last_digest_at;
  if (!force && ago(last) < DIGEST_EVERY) return { ...result, email: 'not due' };
  const stale = result.github.startsWith('failed');
  // Never claim a project is quiet on old information; wait for tomorrow's run, within reason.
  if (stale && !force && ago(last || user.created_at) < GIVE_UP_WAITING) return { ...result, email: 'waiting for GitHub' };

  const mail = buildDigest(rows.map((r) => r.data), appUrl, { stale });
  if (!mail) return { ...result, email: 'nothing to say' };
  const to = await db.email(user.user_id);
  if (!to) return { ...result, email: 'no address' };

  // Claim the slot first, so two overlapping runs can't both send.
  const claimed = new Date().toISOString();
  if (!(await db.claimDigest(user.user_id, last, claimed))) return { ...result, email: 'already sent' };
  try {
    await sendEmail({ to, ...mail, key: `forge-digest-${user.user_id}-${claimed}` });
    return { ...result, email: 'sent' };
  } catch (e) {
    await db.updateSettings(user.user_id, { last_digest_at: last });
    return { ...result, email: `failed: ${e.message}` };
  }
}

/** Daily pass over every account. One account failing never stops the others. */
export async function runDaily(ctx) {
  const results = [];
  for (const user of await ctx.db.settings()) {
    try {
      results.push(await runUser(ctx, user));
    } catch (e) {
      results.push({ error: e.message });
    }
  }
  return results;
}
