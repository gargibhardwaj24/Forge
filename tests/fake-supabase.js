/* global Buffer, process */
/*
 * Test stand-in for Supabase: the real migration on an in-memory Postgres (PGlite), behind just enough of the
 * REST and Auth APIs for Forge. Run directly (node tests/fake-supabase.js) to use the app against it.
 */
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

export const SECRET = 'sb_secret_test';
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
export const tokenFor = (id, email) =>
  `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: id, email, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 86400 })}.sig`;

export async function startFake({ port = 0, users, functions = {} }) {
  const pg = new PGlite();
  await pg.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create schema auth; create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
    grant usage on schema auth, public to anon, authenticated, service_role;
    grant execute on function auth.uid() to anon, authenticated, service_role;`);
  const dir = new URL('../supabase/migrations/', import.meta.url);
  for (const f of readdirSync(dir).sort()) await pg.exec(readFileSync(new URL(f, dir), 'utf8'));
  for (const u of users) await pg.query('insert into auth.users values ($1, $2)', [u.id, u.email]);

  const ident = (s) => {
    if (!/^[a-z_]+$/.test(s)) throw new Error(`bad identifier ${s}`);
    return `"${s}"`;
  };
  const as = (role, uid, fn) =>
    pg.transaction(async (tx) => {
      await tx.query(`select set_config('request.uid', $1, true)`, [uid || '']);
      await tx.exec(`set local role ${role}`);
      return fn(tx);
    });

  const rest = async (method, url, body, who, prefer) => {
    const name = url.pathname.replace('/rest/v1/', '');
    if (name.startsWith('rpc/')) {
      const args = Object.entries(body || {});
      const { rows } = await as(who.role, who.uid, (tx) =>
        tx.query(`select public.${ident(name.slice(4))}(${args.map(([k], i) => `${ident(k)} => $${i + 1}`).join(',')}) as value`, args.map(([, v]) => v)),
      );
      const value = Object.values(rows[0])[0];
      return value === '' || value === null ? [204] : [200, value];
    }
    const params = [];
    const where = [];
    let tail = '';
    const cols = (url.searchParams.get('select') || '*').split(',').map((c) => (c === '*' ? '*' : ident(c.trim()))).join(',');
    for (const [k, v] of url.searchParams) {
      if (['select', 'on_conflict', 'columns'].includes(k)) continue;
      if (k === 'order') tail += ` order by ${ident(v.split('.')[0])}`;
      else if (k === 'limit' || k === 'offset') tail += ` ${k} ${Number(v)}`;
      else if (v === 'is.null') where.push(`${ident(k)} is null`);
      else if (v === 'is.false') where.push(`${ident(k)} is false`);
      else if (v.startsWith('eq.')) where.push(`${ident(k)} = $${params.push(v.slice(3))}`);
      else throw new Error(`filter ${k}=${v}`);
    }
    const cond = where.length ? ` where ${where.join(' and ')}` : '';
    const val = (v) => `$${params.push(v && typeof v === 'object' ? JSON.stringify(v) : v)}`;
    let sql;
    if (method === 'GET') sql = `select ${cols} from public.${ident(name)}${cond}${tail}`;
    if (method === 'PATCH')
      sql = `update public.${ident(name)} set ${Object.entries(body).map(([k, v]) => `${ident(k)} = ${val(v)}`).join(',')}${cond} returning ${cols}`;
    if (method === 'POST') {
      const row = Array.isArray(body) ? body[0] : body;
      const ks = Object.keys(row);
      sql = `insert into public.${ident(name)} (${ks.map(ident).join(',')}) values (${ks.map((k) => val(row[k])).join(',')})`;
      if (/merge-duplicates/.test(prefer)) sql += ` on conflict (user_id) do update set ${ks.map((k) => `${ident(k)} = excluded.${ident(k)}`).join(',')}`;
      sql += ` returning ${cols}`;
    }
    const { rows } = await as(who.role, who.uid, (tx) => tx.query(sql, params));
    return [method === 'POST' ? 201 : 200, rows];
  };

  const server = http.createServer(async (req, res) => {
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': req.headers['access-control-request-headers'] || '*', 'Access-Control-Allow-Methods': '*' };
    const send = (status, data) => {
      res.writeHead(status, { ...headers, 'Content-Type': 'application/json' });
      res.end(status === 204 || data === undefined ? undefined : JSON.stringify(data));
    };
    if (req.method === 'OPTIONS') return send(204);
    const url = new URL(req.url, 'http://x');
    if (url.pathname.startsWith('/functions/v1/')) {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const out = await functions[url.pathname.slice(14)](new Request(url, { method: req.method, headers: req.headers, body: Buffer.concat(chunks) }));
      res.writeHead(out.status, Object.fromEntries(out.headers));
      return res.end(await out.text());
    }
    let raw = '';
    for await (const c of req) raw += c;
    const body = raw ? JSON.parse(raw) : null;
    try {
      const jwt = (req.headers.authorization || '').replace('Bearer ', '').split('.')[1];
      let who = { role: 'anon' };
      if (req.headers.apikey === SECRET) who = { role: 'service_role' };
      else if (jwt) who = { role: 'authenticated', uid: JSON.parse(Buffer.from(jwt, 'base64url')).sub };

      if (url.pathname === '/auth/v1/settings') return send(200, { external: { github: true, email: true } });
      if (url.pathname === '/auth/v1/authorize') {
        const [u] = users;
        const back = url.searchParams.get('redirect_to');
        res.writeHead(302, { Location: `${back}#access_token=${tokenFor(u.id, u.email)}&refresh_token=x&expires_in=86400&token_type=bearer&provider_token=gho_test` });
        return res.end();
      }
      if (url.pathname === '/auth/v1/user') {
        const sub = jwt && JSON.parse(Buffer.from(jwt, 'base64url')).sub;
        const u = users.find((x) => x.id === sub);
        return u ? send(200, { ...u, aud: 'authenticated', role: 'authenticated' }) : send(401, { msg: 'no user' });
      }
      if (url.pathname.startsWith('/auth/v1/admin/users/')) return send(200, users.find((u) => url.pathname.endsWith(u.id)));
      if (url.pathname.startsWith('/auth/v1/')) return send(200, {});
      const [status, rows] = await rest(req.method, url, body, who, req.headers.prefer || '');
      if (/pgrst\.object/.test(req.headers.accept || '')) return rows.length === 1 ? send(status, rows[0]) : send(406, { code: 'PGRST116', message: `${rows.length} rows`, details: `The result contains ${rows.length} rows` });
      return send(status, rows);
    } catch (e) {
      return send(e.code === '23505' ? 409 : e.code === '42501' ? 403 : 400, { code: e.code, message: e.message });
    }
  });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}`, pg, as, close: async () => { server.close(); await pg.close(); } };
}

// Standalone: runs the real reader function against a canned AI answer, for trying the app by hand.
if (process.argv[1]?.endsWith('fake-supabase.js')) {
  const { build } = await import('esbuild');
  const out = new URL('../node_modules/.cache/forge-read.mjs', import.meta.url);
  await build({ entryPoints: ['server/read-entry.js'], bundle: true, format: 'esm', outfile: fileURLToPath(out) });
  const user = { id: '00000000-0000-4000-8000-000000000001', email: 'demo@example.test', user_metadata: { user_name: 'octodemo' } };
  // A second account, to check by hand that the two never see each other's projects.
  const other = { id: '00000000-0000-4000-8000-000000000002', email: 'friend@example.test', user_metadata: { user_name: 'octofriend' } };
  const functions = {};
  const { url } = await startFake({ port: 54999, users: [user, other], functions });
  const env = { SUPABASE_URL: url, SUPABASE_SECRET_KEYS: JSON.stringify({ default: SECRET }), GROQ_API_KEY: 'test' };
  globalThis.Deno = { env: { get: (k) => env[k] }, serve: (h) => (functions['forge-read'] = h) };
  const real = globalThis.fetch;
  globalThis.fetch = async (u, init) => {
    if (!String(u).startsWith('https://api.groq.com')) return real(u, init);
    await new Promise((r) => setTimeout(r, 1500));
    const text = JSON.stringify({
      summary: 'The crawler and link graph work end to end. Login is half done: signup exists, but sessions don\u2019t refresh yet, and there is no deployment.',
      reasons: ['src/crawler.js and src/graph.js are complete and used by the UI', 'The last 3 commits all touch src/auth', 'No deploy config or release'],
      stage: 'building', stage_reason: 'The core features exist in code, but nothing is deployed', progress: 55, confidence: 'medium',
      description: 'Maps a site\u2019s links and flags broken pages', focus: 'login with refresh tokens', next_action: 'Add the /auth/refresh route and rotate tokens',
      milestones: [['Crawler core', true], ['Link graph', true], ['Accounts and login', false], ['Deploy a public beta', false]].map(([title, done]) => ({ id: '', title, done })),
    });
    return new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: text } }] }), { headers: { 'Content-Type': 'application/json' } });
  };
  await import(out);
  console.log(`${url}\n#access_token=${tokenFor(user.id, user.email)}&refresh_token=x&expires_in=86400&token_type=bearer&type=magiclink`);
}
