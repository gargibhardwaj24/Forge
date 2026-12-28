/* global Deno */
import { runDaily } from './daily';
import { makeDb, makeMailer } from './db';

const env = (k) => Deno.env.get(k) || '';
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function serviceKey() {
  try {
    const key = JSON.parse(env('SUPABASE_SECRET_KEYS')).default;
    if (key) return key;
  } catch {
    /* project still on the older key format */
  }
  return env('SUPABASE_SERVICE_ROLE_KEY');
}

Deno.serve(async (req) => {
  const secret = env('FORGE_CRON_SECRET');
  if (!secret || req.headers.get('x-forge-secret') !== secret) return json({ error: 'forbidden' }, 403);
  const missing = ['APP_URL', 'RESEND_API_KEY'].filter((k) => !env(k));
  if (missing.length) return json({ error: `Missing secrets: ${missing.join(', ')}` }, 500);
  const { force = false } = await req.json().catch(() => ({}));
  try {
    const results = await runDaily({
      db: makeDb(env('SUPABASE_URL'), serviceKey()),
      sendEmail: makeMailer(env('RESEND_API_KEY'), env('EMAIL_FROM') || 'Forge <onboarding@resend.dev>'),
      appUrl: env('APP_URL'),
      force: force === true,
    });
    return json({ results });
  } catch (e) {
    return json({ error: e.message }, 500);
  }
});
