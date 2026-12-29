/* global Deno */
import { makeDb, serviceKey } from './db';
import { AUTO_READS_PER_DAY, READS_PER_DAY, ReadError, makeReader } from './read';

const env = (k) => Deno.env.get(k) || '';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

/** Called by the app for a signed-in user. The Groq key never leaves the server. */
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  try {
    const db = makeDb(env('SUPABASE_URL'), serviceKey(env));
    const uid = await db.userFor((req.headers.get('Authorization') || '').replace(/^Bearer /i, ''));
    if (!uid) return json({ error: 'Sign in first.' }, 401);
    if (!env('GROQ_API_KEY')) return json({ error: 'No Groq API key is set up yet (see SETUP.md).' }, 503);
    const body = await req.json().catch(() => ({}));
    if (!(await db.claimRead(uid, body.auto ? AUTO_READS_PER_DAY : READS_PER_DAY))) {
      const error = body.auto
        ? 'Forge has done its automatic readings for today and carries on tomorrow.'
        : `Today’s limit of ${READS_PER_DAY} repo readings is used up. It resets tomorrow.`;
      // The count is per UTC day.
      return json({ error, retryAfter: Math.ceil((86400000 - (Date.now() % 86400000)) / 1000) }, 429);
    }
    return json({ reading: await makeReader(env('GROQ_API_KEY'))(body) });
  } catch (e) {
    if (e instanceof ReadError) return json({ error: e.message, retryAfter: e.retryAfter }, e.retryAfter ? 429 : 502);
    console.error(e);
    return json({ error: 'Reading the repo failed on the server.' }, 500);
  }
});
