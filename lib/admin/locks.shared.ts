/**
 * Edit lock (presence) — pure, client-safe helpers. One private document
 * `admin.lock.<publishedId>` per open editor: who holds it and their last
 * heartbeat. Advisory only: it shows a banner, it never blocks saving.
 */

/** The open editor writes a heartbeat at most this often (only while the tab is visible). */
export const LOCK_HEARTBEAT_MS = 90_000;
/** A lock without a heartbeat for this long no longer counts. */
export const LOCK_STALE_MS = 180_000;

export const LOCK_TYPE = 'adminLock';

export interface EditLock {
  userId: string;
  name: string;
  /** ISO time of the last heartbeat. */
  heartbeatAt: string;
}

/** Private lock document id. `publishedId` must already be validated (assertDocId). */
export function lockDocId(publishedId: string): string {
  return `admin.lock.${publishedId}`;
}

/** True when the lock is missing, malformed or older than LOCK_STALE_MS. */
export function isLockStale(lock: Partial<EditLock> | null | undefined, now: number = Date.now()): boolean {
  if (!lock || typeof lock.heartbeatAt !== 'string' || typeof lock.userId !== 'string' || !lock.userId) return true;
  const t = Date.parse(lock.heartbeatAt);
  if (!Number.isFinite(t)) return true;
  return now - t >= LOCK_STALE_MS;
}

/**
 * Someone else actively editing, or null (no lock, stale lock, or the lock
 * is `userId`'s own — the same user in two tabs is not a conflict).
 */
export function otherActiveHolder(
  lock: Partial<EditLock> | null | undefined,
  userId: string,
  now: number = Date.now(),
): EditLock | null {
  if (isLockStale(lock, now)) return null;
  const l = lock as EditLock;
  if (l.userId === userId) return null;
  return { userId: l.userId, name: typeof l.name === 'string' && l.name.trim() ? l.name.trim().slice(0, 120) : 'Başka bir kullanıcı', heartbeatAt: l.heartbeatAt };
}

/** Banner text: "Ayşe bu içeriği düzenliyor". */
export function lockBannerText(holder: Pick<EditLock, 'name'>): string {
  return `${holder.name} bu içeriği düzenliyor`;
}
