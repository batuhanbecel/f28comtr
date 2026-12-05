import 'server-only';

import { createHash, randomUUID } from 'node:crypto';

import { adminClient } from './client';
import type { SanityDocBase } from './docs';
import { collectRefs } from './refs';

/**
 * Publish snapshots: `admin.snaps.<pid>` (type adminSnapshots) keeps the last
 * SNAPSHOT_MAX published copies of a document, newest first, as a fallback
 * for the History API (whose retention depends on the Sanity plan). Written
 * after the response by publishDocument / publishFields; read by revisions.
 */

export const SNAPSHOT_MAX = 20;
/** A single snapshot larger than this is skipped (keeps the snapshot doc well under Sanity's size limit). */
export const SNAPSHOT_MAX_BYTES = 1_000_000;

export interface SnapshotItem {
  _key: string;
  at: string;
  by: { id: string; name: string };
  /** JSON of the published document. */
  data: string;
  refIds: string[];
  assetRefs: string[];
}

export interface SnapshotsDoc {
  _id: string;
  _type: 'adminSnapshots';
  docId: string;
  docType: string;
  items: SnapshotItem[];
}

/** `admin.snaps.<pid>`, or `admin.snaps.h<sha1[0..24]>` when the id is too long for a document id. */
export function snapshotsDocId(pid: string): string {
  const id = pid.replace(/^drafts\./, '');
  if (id.length > 100) return `admin.snaps.h${createHash('sha1').update(id).digest('hex').slice(0, 24)}`;
  return `admin.snaps.${id}`;
}

/** Pure: the new snapshot list (newest first, capped). */
export function prependSnapshot(items: SnapshotItem[] | null | undefined, item: SnapshotItem, max = SNAPSHOT_MAX): SnapshotItem[] {
  return [item, ...(Array.isArray(items) ? items : [])].slice(0, max);
}

/** Pure: the snapshot entry for `doc`, or null when its JSON is too large. */
export function buildSnapshotItem(
  doc: SanityDocBase,
  actor: { id: string; name: string },
  now: Date = new Date(),
  key: string = randomUUID().replace(/-/g, '').slice(0, 12),
): SnapshotItem | null {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { _rev, _updatedAt, ...rest } = doc;
  const data = JSON.stringify(rest);
  if (data.length > SNAPSHOT_MAX_BYTES) return null;
  const { refIds, assetRefs } = collectRefs(rest);
  return {
    _key: key,
    at: now.toISOString(),
    by: { id: String(actor.id).slice(0, 128), name: String(actor.name).slice(0, 120) },
    data,
    refIds,
    assetRefs,
  };
}

/** Prepends a published copy of `doc` to its snapshot document. Never throws. */
export async function recordSnapshot(doc: SanityDocBase, actor: { id: string; name: string }): Promise<void> {
  try {
    const item = buildSnapshotItem(doc, actor);
    if (!item) {
      console.warn('[admin/snapshots] skipped: document over 1 MB', doc._type);
      return;
    }
    const pid = doc._id.replace(/^drafts\./, '');
    const id = snapshotsDocId(pid);
    const client = adminClient();
    await client.createIfNotExists({ _id: id, _type: 'adminSnapshots', docId: pid, docType: doc._type, items: [] });
    for (let attempt = 0; attempt < 2; attempt++) {
      const current = await client.getDocument<SnapshotsDoc & { _rev: string }>(id);
      if (!current) return;
      try {
        await client
          .patch(id)
          .ifRevisionId(current._rev)
          .set({ docType: doc._type, items: prependSnapshot(current.items, item) })
          .commit({ visibility: 'async' });
        return;
      } catch (err) {
        if ((err as { statusCode?: number }).statusCode !== 409 || attempt === 1) throw err;
      }
    }
  } catch (err) {
    console.error('[admin/snapshots] write failed', err instanceof Error ? err.message : 'unknown');
  }
}
