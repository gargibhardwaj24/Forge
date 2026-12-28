import { merge3, same } from './merge';

/**
 * One sync pass between local projects and the account.
 *
 * base:   { [id]: { data, rev } }, the last version both sides agreed on
 * remote: { list(), insert(id, data), update(id, rev, patch) }; writes return the new rev, or null if
 *         someone else wrote first, in which case the pass runs again on fresh rows.
 *
 * Returns the new base plus changes for the UI: [{ id, from, to }], to === null meaning "remove".
 */
export async function syncOnce({ projects, base, remote }) {
  const local = new Map(projects.map((p) => [p.id, p]));
  const current = new Map(local);
  const agreed = { ...base };

  for (let attempt = 0; attempt < 4; attempt++) {
    let conflict = false;
    const rows = new Map((await remote.list()).map((r) => [r.id, r]));

    for (const id of new Set([...current.keys(), ...Object.keys(agreed), ...rows.keys()])) {
      const l = current.get(id);
      const b = agreed[id];
      const r = rows.get(id);

      if (!r) {
        if (l) {
          const rev = await remote.insert(id, l);
          if (rev == null) conflict = true;
          else agreed[id] = { data: l, rev };
        } else delete agreed[id];
      } else if (r.deleted) {
        // Deleted elsewhere. Keep it only if it was edited here in the meantime.
        if (l && !(b && same(l, b.data))) {
          const rev = await remote.update(id, r.rev, { data: l, deleted: false });
          if (rev == null) conflict = true;
          else agreed[id] = { data: l, rev };
        } else {
          current.delete(id);
          delete agreed[id];
        }
      } else if (!l) {
        if (b) {
          const rev = await remote.update(id, r.rev, { data: {}, deleted: true });
          if (rev == null) conflict = true;
          else delete agreed[id];
        } else {
          current.set(id, r.data);
          agreed[id] = { data: r.data, rev: r.rev };
        }
      } else {
        const merged = same(l, r.data) ? l : merge3(b?.data, l, r.data);
        if (same(merged, r.data)) agreed[id] = { data: merged, rev: r.rev };
        else {
          const rev = await remote.update(id, r.rev, { data: merged, deleted: false });
          if (rev == null) {
            conflict = true;
            continue;
          }
          agreed[id] = { data: merged, rev };
        }
        current.set(id, merged);
      }
    }

    if (!conflict) {
      const changes = [];
      for (const id of new Set([...local.keys(), ...current.keys()])) {
        const from = local.get(id) || null;
        const to = current.get(id) || null;
        if (from !== to && !(from && to && same(from, to))) changes.push({ id, from, to });
      }
      return { base: agreed, changes };
    }
  }
  throw new Error('Forge is being edited somewhere else right now. It will try again shortly.');
}

/** Apply sync results to state that may have moved on while the network was busy. */
export function applyChanges(projects, changes) {
  const byId = new Map(changes.map((c) => [c.id, c]));
  const out = [];
  for (const p of projects) {
    const c = byId.get(p.id);
    byId.delete(p.id);
    if (!c) out.push(p);
    else if (c.to) out.push(p === c.from ? c.to : merge3(c.from, p, c.to));
    else if (p !== c.from) out.push(p);
  }
  // Left over: new from the account, unless it was deleted here mid-sync (then `from` was set).
  for (const c of byId.values()) if (c.to && !c.from) out.push(c.to);
  return out;
}
