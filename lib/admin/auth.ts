import 'server-only';

import { timingSafeEqual } from 'node:crypto';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';

import { ADMIN_COOKIE, getAdminConfig, hmacDigest, isAdminConfigured, verifySessionToken } from './session';

/** True when the request carries a valid admin session cookie. */
export async function hasAdminSession(): Promise<boolean> {
  if (!isAdminConfigured()) return false;
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  return verifySessionToken(token);
}

/**
 * Gate for every admin page loader and server action. Never rely on the
 * proxy alone: server actions are POSTs that a proxy matcher change could
 * silently stop covering.
 */
export async function requireAdmin(): Promise<void> {
  if (!(await hasAdminSession())) redirect('/admin/login');
}

/** Route-handler variant: no redirect, the caller answers 401. */
export async function isAdminRequest(): Promise<boolean> {
  return hasAdminSession();
}

/**
 * Constant-time password check: compare HMAC digests (always 32 bytes) so
 * neither length nor content leaks through timing.
 */
export async function passwordMatches(input: string): Promise<boolean> {
  const config = getAdminConfig();
  if (!config) return false;
  const [given, expected] = await Promise.all([
    hmacDigest(config.secret, `pw:${input}`),
    hmacDigest(config.secret, `pw:${config.password}`),
  ]);
  return timingSafeEqual(given, expected);
}

/* ── Best-effort login limiter (per server instance, in memory) ─────────── */

const WINDOW_MS = 10 * 60 * 1000;
const MAX_FAILURES = 5;
const failures = new Map<string, { count: number; resetAt: number }>();

export async function clientIp(): Promise<string> {
  const h = await headers();
  const forwarded = h.get('x-forwarded-for')?.split(',')[0]?.trim();
  return forwarded || h.get('x-real-ip')?.trim() || 'unknown';
}

/** Minutes until the IP may try again, or 0 when it is not blocked. */
export function loginBlockedFor(ip: string, now = Date.now()): number {
  const record = failures.get(ip);
  if (!record || now > record.resetAt) return 0;
  return record.count >= MAX_FAILURES ? Math.ceil((record.resetAt - now) / 60000) : 0;
}

export function recordLoginFailure(ip: string, now = Date.now()): void {
  // Prune so the map cannot grow without bound.
  if (failures.size > 5000) {
    for (const [key, value] of failures) if (now > value.resetAt) failures.delete(key);
  }
  const record = failures.get(ip);
  if (!record || now > record.resetAt) failures.set(ip, { count: 1, resetAt: now + WINDOW_MS });
  else record.count += 1;
}

export function clearLoginFailures(ip: string): void {
  failures.delete(ip);
}
