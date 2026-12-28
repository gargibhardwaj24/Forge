/* global Buffer, process */
/*
 * Test stand-in for Supabase: the real migration on an in-memory Postgres (PGlite), behind just enough of the
 * REST and Auth APIs for Forge. Run directly (node tests/fake-supabase.js) to use the app against it.
 */
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import http from 'node:http';

export const SECRET = 'sb_secret_test';
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
export const tokenFor = (id, email) =>
  `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: id, email, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 86400 })}.sig`;

export async function startFake({ port = 0, users }) {
  const pg = new PGlite();
  await pg.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create schema auth; create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
    grant usage on schema auth, public to anon, authenticated, service_role;
    grant execute on function auth.uid() to anon, authenticated, service_role;`);
  await pg.exec(readFileSync(new URL('../supabase/migrations/20261228000000_forge.sql', import.meta.url), 'utf8'));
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
      await as(who.role, who.uid, (tx) =>
        tx.query(`select public.${ident(name.slice(4))}(${args.map(([k], i) => `${ident(k)} => $${i + 1}`).join(',')})`, args.map(([, v]) => v)),
      );
      return [204];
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
    let raw = '';
    for await (const c of req) raw += c;
    const body = raw ? JSON.parse(raw) : null;
    try {
      const jwt = (req.headers.authorization || '').replace('Bearer ', '').split('.')[1];
      let who = { role: 'anon' };
      if (req.headers.apikey === SECRET) who = { role: 'service_role' };
      else if (jwt) who = { role: 'authenticated', uid: JSON.parse(Buffer.from(jwt, 'base64url')).sub };

      if (url.pathname === '/auth/v1/user') {
        const u = users.find((x) => x.id === who.uid);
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

if (process.argv[1]?.endsWith('fake-supabase.js')) {
  const user = { id: '00000000-0000-4000-8000-000000000001', email: 'demo@example.test' };
  const { url } = await startFake({ port: 54999, users: [user] });
  console.log(`${url}\n#access_token=${tokenFor(user.id, user.email)}&refresh_token=x&expires_in=86400&token_type=bearer&type=magiclink`);
}
