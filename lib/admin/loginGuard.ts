import 'server-only';

import { createHash } from 'node:crypto';
import { headers } from 'next/headers';

import { adminClient } from './client';

/**
 * Per-IP login throttle persisted in Sanity (`admin.rl.<sha256(ip)[0..24]>`,
 * type adminLoginGuard) so it holds across serverless instances. The raw IP
 * is never stored. Guard failures never block a login on their own: a Sanity
 * outage fails open (the owner must never be locked out by the guard store).
 */

export const IP_LIMIT = 10;
export const IP_WINDOW_MS = 15 * 60 * 1000;

export interface LoginGuard {
  count: number;
  resetAt: string;
}

export function ipKey(ip: string): string {
  return createHash('sha256').update(ip).digest('hex').slice(0, 24);
}

export function guardId(ip: string): string {
  return `admin.rl.${ipKey(ip)}`;
}

/** Minutes until the IP may try again, or 0 when it is not blocked. Pure. */
export function guardBlockedMinutes(guard: LoginGuard | null, now: Date = new Date()): number {
  if (!guard) return 0;
  const reset = Date.parse(guard.resetAt);
  if (!Number.isFinite(reset) || reset <= now.getTime()) return 0;
  return guard.count >= IP_LIMIT ? Math.max(1, Math.ceil((reset - now.getTime()) / 60000)) : 0;
}

/** x-vercel-forwarded-for, then x-real-ip, then the first x-forwarded-for, else 'unknown'. Pure. */
export function pickClientIp(h: { get(name: string): string | null }): string {
  const clean = (v: string | null | undefined) => {
    const s = v?.split(',')[0]?.trim();
    return s && s.length <= 64 ? s : '';
  };
  return clean(h.get('x-vercel-forwarded-for')) || clean(h.get('x-real-ip')) || clean(h.get('x-forwarded-for')) || 'unknown';
}

export async function clientIp(): Promise<string> {
  return pickClientIp(await headers());
}

export async function getGuard(ip: string): Promise<LoginGuard | null> {
  try {
    const doc = await adminClient().fetch<LoginGuard | null>(`*[_id==$id && _type=="adminLoginGuard"][0]{count,resetAt}`, {
      id: guardId(ip),
    });
    return doc && typeof doc.count === 'number' && typeof doc.resetAt === 'string' ? doc : null;
  } catch (err) {
    console.error('[admin/loginGuard] read failed', err instanceof Error ? err.message : 'unknown');
    return null;
  }
}

/** Pure: minutes until `resetAt`, at least 1. */
function minutesUntil(resetAt: string | undefined, now: Date, windowMs: number = IP_WINDOW_MS): number {
  const reset = resetAt ? Date.parse(resetAt) : NaN;
  if (!Number.isFinite(reset)) return Math.ceil(windowMs / 60000);
  return Math.max(1, Math.ceil((reset - now.getTime()) / 60000));
}

export interface AttemptReservation {
  /** Minutes the IP must wait; 0 when this attempt may proceed. */
  blockedMinutes: number;
  /** True when the attempt was counted (release it with releaseAttempt on success). */
  reserved: boolean;
}

/**
 * Counts this login attempt for `ip` BEFORE any password work, so a burst of
 * parallel requests cannot all see a count below the limit. `inc` is atomic
 * and the patched document comes back, so each request sees its own position;
 * only the window reset uses ifRevisionId. Requests past IP_LIMIT in the
 * window are refused. Fails open (never blocks) when Sanity is unreachable.
 */
export async function reserveAttempt(ip: string, now: Date = new Date()): Promise<AttemptReservation> {
  return reserveSlot(guardId(ip), IP_LIMIT, IP_WINDOW_MS, now);
}

/**
 * The counter behind reserveAttempt, for any `admin.rl.<key>` guard document
 * (same type, so the daily purge removes expired ones). Atomic `inc` before
 * the guarded work; fails open when Sanity is unreachable.
 */
export async function reserveSlot(id: string, limit: number, windowMs: number, now: Date = new Date()): Promise<AttemptReservation> {
  const client = adminClient();
  const freshReset = new Date(now.getTime() + windowMs).toISOString();
  try {
    await client.createIfNotExists({ _id: id, _type: 'adminLoginGuard', count: 0, resetAt: freshReset });
    const doc = await client.getDocument<{ _rev: string; count?: number; resetAt?: string }>(id);
    if (doc && (!doc.resetAt || Date.parse(doc.resetAt) <= now.getTime())) {
      try {
        await client.patch(id).ifRevisionId(doc._rev).set({ count: 1, resetAt: freshReset }).commit();
        return { blockedMinutes: 0, reserved: true };
      } catch (err) {
        // Another request reset the window first: fall through and count atomically.
        if ((err as { statusCode?: number }).statusCode !== 409) throw err;
      }
    }
    const after = await client.patch(id).setIfMissing({ count: 0 }).inc({ count: 1 }).commit();
    const count = typeof after?.count === 'number' ? after.count : 0;
    if (count > limit) return { blockedMinutes: minutesUntil(after?.resetAt as string | undefined, now, windowMs), reserved: true };
    return { blockedMinutes: 0, reserved: true };
  } catch (err) {
    console.error('[admin/loginGuard] write failed', err instanceof Error ? err.message : 'unknown');
    return { blockedMinutes: 0, reserved: false };
  }
}

/* ── Password reset requests ("Şifremi unuttum") ────────────────────────── */

/** Reset e-mails per IP and per address, each per RESET_WINDOW_MS. */
export const RESET_IP_LIMIT = 5;
export const RESET_EMAIL_LIMIT = 3;
export const RESET_WINDOW_MS = 60 * 60 * 1000;

/**
 * Guard ids for reset requests: one segment under `admin.rl.` so the login
 * guard purge covers them. Only a hash of the IP / e-mail is stored. Pure.
 */
export function resetGuardId(kind: 'ip' | 'email', value: string): string {
  const prefix = kind === 'ip' ? 'pr' : 'pe';
  const key = createHash('sha256').update(`${kind}:${value.trim().toLowerCase()}`).digest('hex').slice(0, 24);
  return `admin.rl.${prefix}-${key}`;
}

export function reserveResetSlot(kind: 'ip' | 'email', value: string, now: Date = new Date()): Promise<AttemptReservation> {
  return reserveSlot(resetGuardId(kind, value), kind === 'ip' ? RESET_IP_LIMIT : RESET_EMAIL_LIMIT, RESET_WINDOW_MS, now);
}

/* ── Owner code step ────────────────────────────────────────────────────── */

/**
 * The owner has no per-account lock, so the per-IP guard alone would let a
 * caller who already holds ADMIN_PASSWORD spread 6-digit guesses over many
 * IPs. This one account-wide counter caps owner code attempts (all IPs
 * together) per window. Same type and `admin.rl.` prefix as the IP guards,
 * so the daily purge removes it. Rotating ADMIN_PASSWORD voids every pending
 * owner step before it reaches this counter; ADMIN_OWNER_2FA_DISABLE=1 skips
 * the code step entirely.
 */
export const OWNER_CODE_GUARD_ID = 'admin.rl.owner-2fa';
export const OWNER_CODE_LIMIT = 10;
export const OWNER_CODE_WINDOW_MS = 15 * 60 * 1000;

export function reserveOwnerCodeAttempt(now: Date = new Date()): Promise<AttemptReservation> {
  return reserveSlot(OWNER_CODE_GUARD_ID, OWNER_CODE_LIMIT, OWNER_CODE_WINDOW_MS, now);
}

/** Gives back the owner code attempt an accepted code reserved. Never throws. */
export async function releaseOwnerCodeAttempt(): Promise<void> {
  try {
    await adminClient().patch(OWNER_CODE_GUARD_ID).dec({ count: 1 }).commit({ visibility: 'async' });
  } catch (err) {
    console.error('[admin/loginGuard] owner code release failed', err instanceof Error ? err.message : 'unknown');
  }
}

/**
 * Gives back the one attempt a successful login reserved. Only that attempt:
 * earlier failures from the IP stay counted, so logging in with any valid
 * account never resets the throttle on the owner password. Never throws.
 */
export async function releaseAttempt(ip: string): Promise<void> {
  try {
    await adminClient().patch(guardId(ip)).dec({ count: 1 }).commit({ visibility: 'async' });
  } catch (err) {
    console.error('[admin/loginGuard] release failed', err instanceof Error ? err.message : 'unknown');
  }
}

/** Deletes guard documents whose window has ended. Returns how many. */
export async function purgeLoginGuards(now: Date): Promise<number> {
  const client = adminClient();
  const ids = await client.fetch<string[]>(
    `*[_type=="adminLoginGuard" && _id in path("admin.rl.*") && resetAt < $now][0...500]._id`,
    { now: now.toISOString() },
  );
  if (ids.length === 0) return 0;
  let tx = client.transaction();
  for (const id of ids) tx = tx.delete(id);
  await tx.commit({ visibility: 'async' });
  return ids.length;
}
