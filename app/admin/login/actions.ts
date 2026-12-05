'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

import { logActivity, maskEmail } from '@/lib/admin/activity';
import { ownerDisplayName, passwordMatches } from '@/lib/admin/auth';
import { adminClient } from '@/lib/admin/client';
import { clientIp, releaseAttempt, reserveAttempt } from '@/lib/admin/loginGuard';
import { DUMMY_HASH, verifyPassword } from '@/lib/admin/password';
import { isUserRole, OWNER_ID, type AdminRole } from '@/lib/admin/permissions';
import { ADMIN_COOKIE, createSessionToken, isAdminConfigured, ownerFingerprint, safeAdminNext } from '@/lib/admin/session';

export interface LoginState {
  error?: string;
}

const FAILURE_DELAY_MS = 400;
const USER_MAX_FAILURES = 5;
const USER_LOCK_MS = 15 * 60 * 1000;
const GENERIC_FAILURE = 'E-posta veya şifre hatalı.';
const UNKNOWN_ACTOR = { id: 'unknown', name: 'Bilinmeyen' };
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface LoginUserDoc {
  _id: string;
  _rev?: string;
  name?: string;
  email?: string;
  role?: unknown;
  passwordHash?: string;
  tokenVersion?: number;
  disabled?: boolean;
  failedLogins?: number;
  lockedUntil?: string;
}

const LOGIN_QUERY = `*[_type=="adminUser" && _id in path("admin.user.*") && email==$email][0]{_id,_rev,name,email,role,passwordHash,tokenVersion,disabled,failedLogins,lockedUntil}`;

/** The attempt was already counted by reserveAttempt; failures only wait and answer generically. */
async function fail(): Promise<LoginState> {
  await sleep(FAILURE_DELAY_MS);
  return { error: GENERIC_FAILURE };
}

const lockActive = (iso: string | undefined, now: Date) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) && t > now.getTime();
};

async function startSession(p: { sub: string; role: AdminRole; tv: number; pw?: string }): Promise<void> {
  const { token, expires } = await createSessionToken(p);
  (await cookies()).set(ADMIN_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/',
    expires,
  });
}

/**
 * Blank e-mail → owner login with ADMIN_PASSWORD (never locked per account,
 * only per IP). Otherwise an adminUser by e-mail with scrypt verification and
 * a per-account lock after 5 failures.
 *
 * Both counters are bumped atomically BEFORE the password is checked, so a
 * burst of parallel requests cannot slip past them. A locked account answers
 * exactly like a wrong password (same message, same scrypt work) so the lock
 * does not reveal which e-mails exist. A success only gives back its own
 * IP reservation; it never wipes earlier failures.
 */
export async function loginAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  if (!isAdminConfigured()) return { error: 'Panel yapılandırılmamış.' };

  const ip = await clientIp();
  const now = new Date();
  const { blockedMinutes: blocked, reserved } = await reserveAttempt(ip, now);
  if (blocked > 0) {
    await sleep(FAILURE_DELAY_MS);
    return { error: `Çok fazla hatalı deneme. ${blocked} dakika sonra tekrar deneyin.` };
  }

  const password = formData.get('password');
  const rawEmail = formData.get('email');
  const nextRaw = formData.get('next');
  const next = safeAdminNext(typeof nextRaw === 'string' ? nextRaw : null);
  if (typeof password !== 'string' || password.length === 0 || password.length > 256) return fail();
  const email = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '';

  /* ── Owner ─────────────────────────────────────────────────────────── */
  if (!email) {
    if (!(await passwordMatches(password))) {
      logActivity({ id: OWNER_ID, name: ownerDisplayName() }, { action: 'login_failed', detail: 'Sahip girişi' });
      return fail();
    }
    if (reserved) await releaseAttempt(ip);
    await startSession({ sub: OWNER_ID, role: 'owner', tv: 0, pw: await ownerFingerprint() });
    logActivity({ id: OWNER_ID, name: ownerDisplayName() }, { action: 'login' });
    redirect(next);
  }

  /* ── adminUser ─────────────────────────────────────────────────────── */
  if (email.length > 254 || !EMAIL_RE.test(email)) {
    await verifyPassword(password, DUMMY_HASH);
    return fail();
  }

  let user: LoginUserDoc | null;
  try {
    user = await adminClient().fetch<LoginUserDoc | null>(LOGIN_QUERY, { email });
  } catch (err) {
    console.error('[admin/login] user lookup failed', err instanceof Error ? err.message : 'unknown');
    return { error: 'Giriş şu an yapılamıyor. Biraz sonra tekrar deneyin.' };
  }

  if (!user || !user.passwordHash) {
    await verifyPassword(password, DUMMY_HASH);
    logActivity(UNKNOWN_ACTOR, { action: 'login_failed', detail: maskEmail(email) });
    return fail();
  }

  const userId = user._id;
  const actor = { id: userId, name: user.name?.trim() || maskEmail(email) };
  const lockedFailure = async (): Promise<LoginState> => {
    await verifyPassword(password, DUMMY_HASH);
    logActivity(actor, { action: 'login_failed', targetId: userId, targetType: 'adminUser', detail: `${maskEmail(email)} (kilitli)` });
    return fail();
  };
  if (lockActive(user.lockedUntil, now)) return lockedFailure();

  const client = adminClient();
  // An expired lock starts a fresh count (one reset per lock thanks to ifRevisionId).
  if (user.lockedUntil && user._rev) {
    try {
      await client.patch(user._id).ifRevisionId(user._rev).set({ failedLogins: 0 }).unset(['lockedUntil']).commit();
    } catch {
      // Another request reset it first.
    }
  }

  // Count this attempt atomically before verifying; the returned doc is the truth.
  let failures = 0;
  try {
    const counted = await client.patch(user._id).setIfMissing({ failedLogins: 0 }).inc({ failedLogins: 1 }).commit();
    failures = typeof counted?.failedLogins === 'number' ? counted.failedLogins : 0;
    if (lockActive(counted?.lockedUntil as string | undefined, now)) return lockedFailure();
  } catch (err) {
    console.error('[admin/login] attempt count failed', err instanceof Error ? err.message : 'unknown');
  }
  const setLock = async () => {
    try {
      await client.patch(userId).set({ lockedUntil: new Date(now.getTime() + USER_LOCK_MS).toISOString() }).commit();
    } catch (err) {
      console.error('[admin/login] lock update failed', err instanceof Error ? err.message : 'unknown');
    }
  };
  if (failures > USER_MAX_FAILURES) {
    await setLock();
    return lockedFailure();
  }

  const ok = await verifyPassword(password, user.passwordHash);
  if (!ok || user.disabled || !isUserRole(user.role)) {
    if (!ok && failures >= USER_MAX_FAILURES) await setLock();
    logActivity(actor, { action: 'login_failed', targetId: user._id, targetType: 'adminUser', detail: maskEmail(email) });
    return fail();
  }

  try {
    await adminClient()
      .patch(user._id)
      .unset(['failedLogins', 'lockedUntil'])
      .set({ lastLoginAt: now.toISOString() })
      .commit({ visibility: 'async' });
  } catch (err) {
    console.error('[admin/login] lastLoginAt update failed', err instanceof Error ? err.message : 'unknown');
  }
  try {
    await startSession({ sub: user._id, role: user.role, tv: user.tokenVersion ?? 0 });
  } catch (err) {
    // e.g. an adminUser id outside admin.user.<uuid> — refuse rather than 500.
    console.error('[admin/login] session failed', err instanceof Error ? err.message : 'unknown');
    return { error: 'Giriş şu an yapılamıyor. Biraz sonra tekrar deneyin.' };
  }
  if (reserved) await releaseAttempt(ip);
  logActivity(actor, { action: 'login' });
  redirect(next);
}
