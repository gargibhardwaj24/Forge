import { nextDraft } from '../src/lib/drafts';
import { getNeglected, getNudges, getSuggestions, lastContext, workDays } from '../src/lib/insights';

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const days = (n) => `${n} ${n === 1 ? 'day' : 'days'}`;
const MAX = 5;

/** The weekly email, or null when there is nothing worth interrupting someone for. */
export function buildDigest(projects, appUrl, { stale = false } = {}) {
  const quiet = [...getNudges(projects), ...getNeglected(projects)];
  const ready = getSuggestions(projects);
  if (!quiet.length && !ready.length) return null;

  const base = appUrl.replace(/\/+$/, '');
  const link = (p, q = '') => `${base}/#/p/${encodeURIComponent(p.id)}${q}`;
  const first = quiet[0];
  const subject = first
    ? quiet.length === 1
      ? `${first.name} has been quiet for ${days(workDays(first))}`
      : `${first.name} and ${quiet.length - 1} more have gone quiet`
    : ready[0].github.suggestion.kind === 'shipped'
      ? `Is ${ready[0].name} shipped?`
      : `Time to archive ${ready[0].name}?`;

  const items = quiet.slice(0, MAX).map((p) => {
    const on = lastContext(p);
    const next = p.nextAction || nextDraft(p)?.text;
    const lines = [on && `You were on ${on}.`, next && `Next: ${next}`].filter(Boolean);
    return {
      name: p.name,
      url: link(p),
      head: `${p.status === 'paused' ? 'paused, ' : ''}${days(workDays(p))} without work`,
      lines,
      actions: [
        ['Continue', link(p, '?log=1')],
        [p.status === 'paused' ? 'Keep paused' : 'Pause', link(p, '?do=paused')],
        ['Archive', link(p, '?do=archived')],
      ],
    };
  });
  ready.slice(0, MAX).forEach((p) =>
    items.push({ name: p.name, url: link(p), head: p.github.suggestion.text, lines: [], actions: [['Decide', link(p)]] }),
  );
  const hidden = Math.max(0, quiet.length - MAX);
  const notes = [
    hidden && `${hidden} more waiting in Forge: ${base}/#/review`,
    stale && 'GitHub couldn’t be checked recently, so very new commits may be missing here.',
  ].filter(Boolean);

  const text = [
    ...items.map((i) =>
      [`${i.name} (${i.head})`, ...i.lines, ...i.actions.map(([l, u]) => `${l}: ${u}`)].join('\n'),
    ),
    ...notes,
    `Turn these emails off: ${base}/#/account`,
  ].join('\n\n');

  const html = `<div style="font:15px/1.6 -apple-system,'Segoe UI',sans-serif;color:#2b2229;max-width:540px;margin:0 auto;padding:24px 16px">
${items
  .map(
    (i) => `<div style="padding:18px 0;border-bottom:1px solid #eadfe7">
<a href="${esc(i.url)}" style="font-size:19px;color:#2b2229;text-decoration:none">${esc(i.name)}</a>
<span style="color:#8a7a85;font-size:13px">&nbsp; ${esc(i.head)}</span>
${i.lines.map((l) => `<div>${esc(l)}</div>`).join('\n')}
<div style="margin-top:8px">${i.actions.map(([l, u]) => `<a href="${esc(u)}" style="color:#8f4f7d;margin-right:18px">${esc(l)}</a>`).join('')}</div>
</div>`,
  )
  .join('\n')}
${notes.map((n) => `<p style="color:#8a7a85;font-size:13px">${esc(n)}</p>`).join('\n')}
<p style="color:#8a7a85;font-size:12px">Forge writes at most once a week, and only when something needs you. <a href="${esc(base)}/#/account" style="color:#8a7a85">Turn these off</a></p>
</div>`;

  return { subject, text, html };
}
