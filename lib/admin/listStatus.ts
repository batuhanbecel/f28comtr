import 'server-only';

import { adminClient } from './client';

/**
 * Status helpers for the content lists: pending schedules per document
 * (the "Planlı" tab / badge) and trash counts per original type (the "Çöp"
 * tab). Both read private admin.* documents only.
 */

export interface PendingSchedule {
  runAt: string;
  action: 'publish' | 'unpublish';
}

/** Earliest pending schedule per document id (optionally limited to `ids`). */
export async function getPendingScheduleMap(ids?: string[]): Promise<Map<string, PendingSchedule>> {
  const filter = Array.isArray(ids);
  const list = filter ? ids.filter((x) => typeof x === 'string').slice(0, 2000) : [];
  const map = new Map<string, PendingSchedule>();
  if (filter && list.length === 0) return map;
  const rows = await adminClient().fetch<{ docId?: string; runAt?: string; action?: string }[]>(
    `*[_type == "adminSchedule" && _id in path("admin.schedule.*") && status == "pending"${filter ? ' && docId in $ids' : ''}] | order(runAt asc){docId, runAt, action}`,
    filter ? { ids: list } : {},
  );
  for (const r of rows) {
    if (!r.docId || !r.runAt || (r.action !== 'publish' && r.action !== 'unpublish')) continue;
    if (!map.has(r.docId)) map.set(r.docId, { runAt: r.runAt, action: r.action });
  }
  return map;
}

/** Number of trashed documents per original `_type`. */
export async function getTrashCounts(): Promise<Record<string, number>> {
  const types = await adminClient().fetch<(string | null)[]>(
    `*[_type == "adminTrash" && _id in path("admin.trash.*")].originalType`,
  );
  const counts: Record<string, number> = {};
  for (const t of types) if (typeof t === 'string' && t) counts[t] = (counts[t] ?? 0) + 1;
  return counts;
}
