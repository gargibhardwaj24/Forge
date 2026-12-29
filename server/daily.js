import { gatherEvidence } from '../src/lib/evidence';
import { applyGitHub, collect } from '../src/lib/github';
import { merge3, same } from '../src/lib/merge';
import { applyReading, readerContext, readingDue } from '../src/lib/reading';
import { DAY, withProgress } from '../src/lib/util';
import { buildDigest } from './digest';
import { AUTO_READS_PER_DAY, READ_GAP } from './read';

// Hosted functions have a time limit; whatever doesn't fit is read tomorrow, or when the app is opened.
const READS_PER_RUN = 2;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
    await save(db, user, row, next);
  }
  await db.updateSettings(user.user_id, { last_github_sync_at: now });
  return token;
}

async function save(db, user, row, next) {
  const before = row.data;
  let target = next;
  let rev = row.rev;
  for (let i = 0; i < 4; i++) {
    if (await db.updateProject(user.user_id, row.id, rev, target)) {
      row.data = target;
      row.rev = rev + 1;
      return;
    }
    // Edited in the app meanwhile: fold our findings into that version.
    const fresh = await db.project(user.user_id, row.id);
    if (!fresh || fresh.deleted) {
      row.gone = true;
      return;
    }
    target = merge3(before, fresh.data, next);
    rev = fresh.rev;
    row.data = fresh.data;
    row.rev = fresh.rev;
  }
}

/** Has the AI re-read repos with new pushes, newest first and spaced to fit Groq's per-minute allowance. */
async function readRepos({ db, read, budget, wait = sleep }, user, rows, token) {
  const due = rows
    .filter((r) => !r.gone && readingDue(r.data))
    .sort((a, b) => b.data.github.pushedAt.localeCompare(a.data.github.pushedAt));
  let done = 0;
  for (const row of due) {
    if (!budget.reads) break;
    try {
      const p = row.data;
      const evidence = await gatherEvidence(p, token);
      if (!evidence) continue;
      if (!(await db.claimRead(user.user_id, AUTO_READS_PER_DAY))) break;
      if (budget.lastRead) await wait(Math.max(0, budget.lastRead + READ_GAP - Date.now()));
      budget.reads -= 1;
      budget.lastRead = Date.now();
      const { text, ...facts } = evidence;
      const reading = await read({ project: readerContext(p), evidence: text });
      const r = { ...reading, ...facts, repo: p.github.repo, pushedAt: p.github.pushedAt };
      await save(db, user, row, applyReading(p, r, new Date().toISOString()));
      done += 1;
    } catch (e) {
      console.error(`Reading failed: ${e.message}`);
    }
  }
  return `${done} of ${due.length}`;
}

async function runUser(ctx, user) {
  const { db, sendEmail, appUrl, force } = ctx;
  const result = { github: 'off', email: 'off' };
  let rows = await db.projects(user.user_id);

  if (user.github_username) {
    try {
      const token = await syncGitHub(db, user, rows);
      if (ctx.read) result.read = await readRepos(ctx, user, rows, token);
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
export async function runDaily(options) {
  const ctx = { ...options, budget: { reads: READS_PER_RUN } };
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
