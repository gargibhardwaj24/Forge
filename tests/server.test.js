import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { runDaily } from '../server/daily';
import { makeDb } from '../server/db';
import { SECRET, startFake, tokenFor } from './fake-supabase';
import { ago, project } from './helpers';

const [A, B] = [1, 2].map((n) => ({ id: `00000000-0000-4000-8000-00000000000${n}`, email: `u${n}@example.test` }));
let fake;
let db;
const client = (u) =>
  createClient(fake.url, 'sb_publishable_test', {
    global: { headers: u ? { Authorization: `Bearer ${tokenFor(u.id, u.email)}` } : {} },
    auth: { persistSession: false },
    realtime: { transport: class {} }, // unused; Node 20 has no built-in WebSocket
  });
beforeAll(async () => {
  fake = await startFake({ users: [A, B] });
  db = makeDb(fake.url, SECRET);
}, 30000);
afterAll(() => fake.close());
beforeEach(() => fake.pg.exec('truncate forge_projects, forge_settings, forge_github_tokens'));

describe('database rules', () => {
  it('keeps accounts apart', async () => {
    await client(A).from('forge_projects').insert({ user_id: A.id, id: 'p1', data: project() }).throwOnError();
    expect((await client(A).from('forge_projects').select('id')).data).toHaveLength(1);
    expect((await client(B).from('forge_projects').select('id')).data).toHaveLength(0);
    expect((await client(B).from('forge_projects').update({ deleted: true }).eq('id', 'p1').select('id')).data).toHaveLength(0);
    expect((await client(B).from('forge_projects').insert({ user_id: A.id, id: 'x', data: {} })).error).toBeTruthy();
    expect((await client(null).from('forge_projects').select('id')).error).toBeTruthy();
  });
  it('lets a stored token be replaced but never read by the browser', async () => {
    await client(A).rpc('forge_set_github_token', { new_token: 'fake-token' }).throwOnError();
    expect((await client(A).from('forge_github_tokens').select('token')).error).toBeTruthy();
    expect((await client(A).from('forge_settings').select('*').single()).data.github_token_saved).toBe(true);
    expect(await db.token(A.id)).toBe('fake-token');
    await client(A).rpc('forge_set_github_token', { new_token: null }).throwOnError();
    expect(await db.token(A.id)).toBe('');
    expect((await client(null).rpc('forge_set_github_token', { new_token: 'x' })).error).toBeTruthy();
  });
  it('protects job bookkeeping and rejects stale writes', async () => {
    await client(A).from('forge_settings').upsert({ user_id: A.id, timezone: 'UTC' }).throwOnError();
    expect((await client(A).from('forge_settings').update({ last_digest_at: ago(0) }).eq('user_id', A.id)).error).toBeTruthy();
    await client(A).from('forge_projects').insert({ user_id: A.id, id: 'p1', data: {} }).throwOnError();
    expect(await db.updateProject(A.id, 'p1', 1, { n: 1 })).toBe(true);
    expect(await db.updateProject(A.id, 'p1', 1, { n: 2 })).toBe(false);
  });
});

describe('daily job', () => {
  let sent;
  let gh;
  const run = (over) => runDaily({ db, appUrl: 'https://x.app', sendEmail: async (m) => sent.push(m), ...over });
  const account = async (u, settings = {}, p = project()) => {
    await client(u).from('forge_settings').upsert({ user_id: u.id, timezone: 'Asia/Kolkata', ...settings }).throwOnError();
    await client(u).from('forge_projects').insert({ user_id: u.id, id: p.id, data: p }).throwOnError();
  };
  beforeEach(() => {
    sent = [];
    const real = globalThis.fetch;
    vi.stubGlobal('fetch', (url, init) => (String(url).startsWith('https://api.github.com') ? gh(String(url)) : real(url, init)));
    return () => vi.unstubAllGlobals();
  });
  const ok = (d) => new Response(JSON.stringify(d), { status: 200 });

  it('emails once, then waits a week', async () => {
    await account(A);
    expect((await run())[0].email).toBe('sent');
    expect(sent[0]).toMatchObject({ to: A.email, subject: 'Spyder has been quiet for 10 days' });
    expect((await run())[0].email).toBe('not due');
    await fake.pg.query('update forge_settings set last_digest_at = $1', [ago(7)]);
    expect((await run())[0].email).toBe('sent');
    expect(sent).toHaveLength(2);
  });
  it('two overlapping runs send one email', async () => {
    await account(A);
    await Promise.all([run(), run()]);
    expect(sent).toHaveLength(1);
  });
  it('respects the off switch, and retries after a failed send', async () => {
    await account(A, { email_enabled: false });
    await account(B);
    const res = await run({ sendEmail: async () => { throw new Error('down'); } });
    expect(res.map((r) => r.email)).toEqual(['off', 'failed: down']);
    expect((await run())[1].email).toBe('sent');
  });
  it('sees work on a feature branch, so the project isn’t called quiet', async () => {
    await account(A, { github_username: 'me' }, project({ github: { repo: 'me/spyder' } }));
    const pushed = ago(1);
    gh = async (url) => {
      if (url.includes('/users/me/repos'))
        return ok([{ full_name: 'me/spyder', name: 'spyder', html_url: 'https://github.com/me/spyder', pushed_at: pushed, default_branch: 'main' }]);
      if (url.includes('/activity')) return ok([{ ref: 'refs/heads/auth', timestamp: ago(1), activity_type: 'push', actor: { type: 'User' } }]);
      if (url.includes('sha=auth')) return ok([{ sha: 'abc', html_url: '', commit: { message: 'feat: rotate refresh tokens', author: { date: ago(1) } } }]);
      if (url.includes('/issues')) return new Response('{}', { status: 403 });
      if (url.includes('/releases')) return new Response('{}', { status: 404 });
      return ok([]);
    };
    expect(await run()).toEqual([{ github: 'ok', email: 'nothing to say' }]);
    const [row] = await db.projects(A.id);
    expect(row.data.github).toMatchObject({ focusDraft: 'rotate refresh tokens', branch: 'auth' });
    await run();
    const [after] = await db.projects(A.id);
    expect(after.data).toEqual({ ...row.data, github: { ...row.data.github, syncedAt: after.data.github.syncedAt } });
    expect(after.rev).toBe(row.rev);
  });
  it('holds the email when GitHub is unreachable', async () => {
    await account(A, { github_username: 'me' }, project({ github: { repo: 'me/spyder' } }));
    gh = async () => new Response('{}', { status: 500 });
    expect((await run())[0].email).toBe('waiting for GitHub');
    expect(sent).toHaveLength(0);
  });
});

it('the deployed bundle checks its secret and runs', async () => {
  let handler;
  const env = { FORGE_CRON_SECRET: 's', APP_URL: 'https://x.app', RESEND_API_KEY: 'k', SUPABASE_URL: fake.url, SUPABASE_SECRET_KEYS: JSON.stringify({ default: SECRET }) };
  vi.stubGlobal('Deno', { env: { get: (k) => env[k] }, serve: (h) => (handler = h) });
  await import('../supabase/functions/forge-daily/index.ts');
  const call = (secret) => handler(new Request('https://f', { method: 'POST', headers: { 'x-forge-secret': secret }, body: '{}' }));
  expect((await call('wrong')).status).toBe(403);
  expect(await (await call('s')).json()).toEqual({ results: [] });
  vi.unstubAllGlobals();
});
