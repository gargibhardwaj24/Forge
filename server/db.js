/** Minimal Supabase REST client for the daily job (service access, server only). */
export function makeDb(url, key, fetchImpl = fetch) {
  const headers = {
    apikey: key,
    'Content-Type': 'application/json',
    // Old-style keys are JWTs and also go in Authorization; new sb_secret_ keys must not.
    ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}),
  };
  const call = async (path, init = {}) => {
    const res = await fetchImpl(url + path, { ...init, headers: { ...headers, ...init.headers } });
    if (!res.ok) throw new Error(`Supabase ${res.status} on ${path.split('?')[0]}: ${(await res.text()).slice(0, 200)}`);
    return res.json();
  };
  const all = async (path) => {
    const out = [];
    for (let offset = 0; ; offset += 500) {
      const page = await call(`/rest/v1/${path}&limit=500&offset=${offset}`);
      out.push(...page);
      if (page.length < 500) return out;
    }
  };
  const patch = (path, body) =>
    call(`/rest/v1/${path}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(body) });
  const q = encodeURIComponent;

  return {
    settings: () => all('forge_settings?select=*&order=user_id'),
    projects: (uid) => all(`forge_projects?select=id,data,rev&user_id=eq.${uid}&deleted=is.false&order=id`),
    project: async (uid, id) =>
      (await call(`/rest/v1/forge_projects?select=id,data,rev,deleted&user_id=eq.${uid}&id=eq.${q(id)}`))[0],
    updateProject: async (uid, id, rev, data) =>
      (await patch(`forge_projects?select=rev&user_id=eq.${uid}&id=eq.${q(id)}&rev=eq.${rev}`, { data })).length > 0,
    updateSettings: (uid, body) => patch(`forge_settings?select=user_id&user_id=eq.${uid}`, body),
    claimDigest: async (uid, last, now) =>
      (
        await patch(
          `forge_settings?select=user_id&user_id=eq.${uid}&last_digest_at=${last ? `eq.${q(last)}` : 'is.null'}`,
          { last_digest_at: now },
        )
      ).length > 0,
    token: async (uid) => (await call(`/rest/v1/forge_github_tokens?select=token&user_id=eq.${uid}`))[0]?.token || '',
    email: async (uid) => (await call(`/auth/v1/admin/users/${uid}`)).email,
  };
}

export function makeMailer(apiKey, from, fetchImpl = fetch) {
  return async ({ to, subject, html, text, key }) => {
    const res = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': key },
      body: JSON.stringify({ from, to: [to], subject, html, text }),
    });
    if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 200)}`);
  };
}
