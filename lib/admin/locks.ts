import 'server-only';

import { adminClient } from './client';
import { assertDocId, toDraftId } from './docs';
import { LOCK_STALE_MS, LOCK_TYPE, lockDocId, otherActiveHolder, type EditLock } from './locks.shared';

/**
 * Edit locks (presence): `admin.lock.<publishedId>` {docId, userId, name,
 * heartbeatAt}. Read and written only with the server token (dotted ids are
 * invisible to the anonymous CDN). Advisory — saving never checks a lock.
 */

type Actor = { id: string; name: string };

interface LockRow extends Partial<EditLock> {
  _id: string;
  _rev?: string;
}

export interface LockStatus {
  /** True when `actor` holds the lock after this call. */
  held: boolean;
  /** Someone else actively editing (null when free, stale or ours). */
  holder: EditLock | null;
}

function isConflict(err: unknown): boolean {
  const code = (err as { statusCode?: number } | null)?.statusCode;
  return code === 409 || code === 412;
}

async function readLock(id: string): Promise<LockRow | null> {
  return adminClient().fetch<LockRow | null>(`*[_id == $id][0]{_id, _rev, userId, name, heartbeatAt}`, { id });
}

/**
 * True when `docId` (published or draft) is a document of `type`. The editor
 * action checks this before a heartbeat, so locks are only written for real
 * editor targets and the capability check matches the document's own type.
 */
export async function lockTargetExists(docId: string, type: string): Promise<boolean> {
  const pid = assertDocId(docId);
  const n = await adminClient().fetch<number>(`count(*[_id in [$id, $draftId] && _type == $type])`, {
    id: pid,
    draftId: toDraftId(pid),
    type,
  });
  return typeof n === 'number' && n > 0;
}

/** Current lock status for `actor` without writing anything. */
export async function getLockStatus(docId: string, actor: Actor, now: Date = new Date()): Promise<LockStatus> {
  const pid = assertDocId(docId);
  const lock = await readLock(lockDocId(pid));
  const holder = otherActiveHolder(lock, actor.id, now.getTime());
  return { held: !holder && lock?.userId === actor.id, holder };
}

/**
 * Heartbeat: take or refresh the lock unless someone else holds an active
 * one. `takeover` ("Devral") overwrites another user's active lock. Writes
 * are guarded by the revision read, so two editors racing for a free lock
 * end with one holder.
 */
export async function heartbeatLock(
  docId: string,
  actor: Actor,
  opts: { takeover?: boolean; now?: Date } = {},
): Promise<LockStatus> {
  const pid = assertDocId(docId);
  const now = opts.now ?? new Date();
  const id = lockDocId(pid);
  const client = adminClient();
  const lock = await readLock(id);
  const holder = otherActiveHolder(lock, actor.id, now.getTime());
  if (holder && !opts.takeover) return { held: false, holder };

  const fields = {
    docId: pid,
    userId: actor.id.slice(0, 128),
    name: (actor.name || 'Kullanıcı').slice(0, 120),
    heartbeatAt: now.toISOString(),
  };
  try {
    if (lock?._rev) {
      await client
        .transaction()
        .patch(id, (p) => p.ifRevisionId(lock._rev as string).set(fields))
        .commit({ visibility: 'async' });
    } else {
      await client.transaction().create({ _id: id, _type: LOCK_TYPE, ...fields }).commit({ visibility: 'async' });
    }
  } catch (err) {
    if (!isConflict(err)) throw err;
    // Someone else wrote first: report what is there now.
    const fresh = await readLock(id);
    const other = otherActiveHolder(fresh, actor.id, now.getTime());
    return { held: !other && fresh?.userId === actor.id, holder: other };
  }
  return { held: true, holder: null };
}

/** Removes the lock when `actor` holds it (best effort on editor close). Returns whether it was removed. */
export async function releaseLock(docId: string, actor: Actor): Promise<boolean> {
  const pid = assertDocId(docId);
  const id = lockDocId(pid);
  const lock = await readLock(id);
  if (!lock || lock.userId !== actor.id) return false;
  try {
    const tx = adminClient().transaction();
    if (lock._rev) tx.patch(id, (p) => p.ifRevisionId(lock._rev as string));
    await tx.delete(id).commit({ visibility: 'async' });
    return true;
  } catch (err) {
    if (isConflict(err)) return false; // Taken over or refreshed meanwhile.
    throw err;
  }
}

/** Removes every lock held by `userId` (password reset, user disabled). Returns how many. */
export async function releaseLocksOf(userId: string): Promise<number> {
  if (typeof userId !== 'string' || !userId) return 0;
  const client = adminClient();
  const ids = await client.fetch<string[]>(
    `*[_type == $type && _id in path("admin.lock.**") && userId == $userId][0...200]._id`,
    { type: LOCK_TYPE, userId },
  );
  if (!ids?.length) return 0;
  const tx = client.transaction();
  for (const id of ids) tx.delete(id);
  await tx.commit({ visibility: 'async' });
  return ids.length;
}

/** Deletes locks without a heartbeat for longer than LOCK_STALE_MS (housekeeping). Returns how many. */
export async function purgeStaleLocks(now: Date = new Date()): Promise<number> {
  const client = adminClient();
  const cutoff = new Date(now.getTime() - LOCK_STALE_MS).toISOString();
  const ids = await client.fetch<string[]>(
    `*[_type == $type && _id in path("admin.lock.**") && (!defined(heartbeatAt) || heartbeatAt < $cutoff)][0...200]._id`,
    { type: LOCK_TYPE, cutoff },
  );
  if (!ids?.length) return 0;
  const tx = client.transaction();
  for (const id of ids) tx.delete(id);
  await tx.commit({ visibility: 'async' });
  return ids.length;
}
