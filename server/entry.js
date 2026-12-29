/* global Deno */
import { runDaily } from './daily';
import { makeDb, makeMailer, serviceKey } from './db';
import { makeReader } from './read';

const env = (k) => Deno.env.get(k) || '';
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  const secret = env('FORGE_CRON_SECRET');
  if (!secret || req.headers.get('x-forge-secret') !== secret) return json({ error: 'forbidden' }, 403);
  const missing = ['APP_URL', 'RESEND_API_KEY'].filter((k) => !env(k));
  if (missing.length) return json({ error: `Missing secrets: ${missing.join(', ')}` }, 500);
  const { force = false } = await req.json().catch(() => ({}));
  try {
    const results = await runDaily({
      db: makeDb(env('SUPABASE_URL'), serviceKey(env)),
      sendEmail: makeMailer(env('RESEND_API_KEY'), env('EMAIL_FROM') || 'Forge <onboarding@resend.dev>'),
      appUrl: env('APP_URL'),
      read: env('GROQ_API_KEY') ? makeReader(env('GROQ_API_KEY')) : null,
      force: force === true,
    });
    return json({ results });
  } catch (e) {
    return json({ error: e.message }, 500);
  }
});
