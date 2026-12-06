'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

import { logActivity, maskEmail } from '@/lib/admin/activity';
import { ownerDisplayName, passwordMatches } from '@/lib/admin/auth';
import { adminClient } from '@/lib/admin/client';
import {
  clientIp,
  releaseAttempt,
  releaseOwnerCodeAttempt,
  reserveAttempt,
  reserveOwnerCodeAttempt,
} from '@/lib/admin/loginGuard';
import { DUMMY_HASH, verifyPassword } from '@/lib/admin/password';
import { isUserRole, OWNER_ID, type AdminRole } from '@/lib/admin/permissions';
import { ADMIN_COOKIE, createSessionToken, isAdminConfigured, ownerFingerprint, safeAdminNext } from '@/lib/admin/session';
import {
  checkSecondFactor,
  clearPendingTwoFactor,
  getOwnerTwoFactorDoc,
  ownerTwoFactorDisabledByEnv,
  ownerTwoFactorState,
  readPendingTwoFactor,
  recoverySalt,
  secondFactorPatch,
  setPendingTwoFactor,
  totpActive,
  type TotpFields,
} from '@/lib/admin/twoFactor';

export interface LoginState {
  error?: string;
}

const FAILURE_DELAY_MS = 400;
const USER_MAX_FAILURES = 5;
const USER_LOCK_MS = 15 * 60 * 1000;
const GENERIC_FAILURE = 'E-posta veya şifre hatalı.';
const CODE_FAILURE = 'Kod hatalı ya da kullanılmış. Tekrar deneyin.';
const UNAVAILABLE = 'Giriş şu an yapılamıyor. Biraz sonra tekrar deneyin.';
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
  /** True when a second factor is required (the secret itself is never read here). */
  totp?: boolean;
}

const LOGIN_QUERY = `*[_type=="adminUser" && _id in path("admin.user.*") && email==$email][0]{_id,_rev,name,email,role,passwordHash,tokenVersion,disabled,failedLogins,lockedUntil,"totp": totpEnabled == true && defined(totpSecret)}`;

type CodeUserDoc = Omit<LoginUserDoc, 'totp' | 'passwordHash'> & TotpFields;

const CODE_QUERY = `*[_id==$id && _type=="adminUser"][0]{_id,_rev,name,email,role,tokenVersion,disabled,failedLogins,lockedUntil,totpEnabled,totpSecret,totpLastStep,totpRecovery}`;

/** The attempt was already counted by reserveAttempt; failures only wait and answer generically. */
async function fail(message: string = GENERIC_FAILURE): Promise<LoginState> {
  await sleep(FAILURE_DELAY_MS);
  return { error: message };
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
 * Atomic per-account failure counter shared by the password and the code
 * step: counts this attempt BEFORE verifying and returns the patched
 * document (the truth for concurrent requests), plus a lock setter.
 */
async function countUserAttempt<T extends { _id: string; _rev?: string; lockedUntil?: string }>(
  user: T,
  now: Date,
): Promise<{ failures: number; locked: boolean; counted: (T & { _rev?: string }) | null; setLock: () => Promise<void> }> {
  const client = adminClient();
  // An expired lock starts a fresh count (one reset per lock thanks to ifRevisionId).
  if (user.lockedUntil && user._rev) {
    try {
      await client.patch(user._id).ifRevisionId(user._rev).set({ failedLogins: 0 }).unset(['lockedUntil']).commit();
    } catch {
      // Another request reset it first.
    }
  }
  let failures = 0;
  let locked = false;
  let counted: (T & { _rev?: string }) | null = null;
  try {
    const after = (await client.patch(user._id).setIfMissing({ failedLogins: 0 }).inc({ failedLogins: 1 }).commit()) as unknown as
      | (T & { failedLogins?: number; _rev?: string })
      | null
      | undefined;
    failures = typeof after?.failedLogins === 'number' ? after.failedLogins : 0;
    locked = lockActive(after?.lockedUntil, now);
    counted = after && typeof after._id === 'string' ? after : null;
  } catch (err) {
    console.error('[admin/login] attempt count failed', err instanceof Error ? err.message : 'unknown');
  }
  const setLock = async () => {
    try {
      await client.patch(user._id).set({ lockedUntil: new Date(now.getTime() + USER_LOCK_MS).toISOString() }).commit();
    } catch (err) {
      console.error('[admin/login] lock update failed', err instanceof Error ? err.message : 'unknown');
    }
  };
  return { failures, locked, counted, setLock };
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
 *
 * With two-factor authentication on, a correct password only sets the
 * short-lived pending cookie and returns to /admin/login for the code step.
 * The password was right, so this step gives back its own IP reservation
 * (otherwise every 2FA login would leave one IP failure behind and a shared
 * office IP would block itself). Its own account attempt goes back too
 * (otherwise 4 typos + the right password + the right code would lock the
 * account before the code is checked); earlier failures stay until a code
 * is accepted, and every code attempt counts on the account and reserves its
 * own IP slot (plus the owner-wide slot), so re-entering the password buys
 * no extra guesses.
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
    const twoFactor = await ownerTwoFactorState();
    if (twoFactor === 'error') return { error: UNAVAILABLE };
    if (twoFactor === 'on') {
      await setPendingTwoFactor({ sub: OWNER_ID, role: 'owner', tv: 0, pw: await ownerFingerprint(), next });
      if (reserved) await releaseAttempt(ip);
      redirect('/admin/login');
    }
    if (reserved) await releaseAttempt(ip);
    await startSession({ sub: OWNER_ID, role: 'owner', tv: 0, pw: await ownerFingerprint() });
    await clearPendingTwoFactor();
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
    return { error: UNAVAILABLE };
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

  // Count this attempt atomically before verifying; the returned doc is the truth.
  const attempt = await countUserAttempt(user, now);
  if (attempt.locked) return lockedFailure();
  if (attempt.failures > USER_MAX_FAILURES) {
    await attempt.setLock();
    return lockedFailure();
  }

  const ok = await verifyPassword(password, user.passwordHash);
  if (!ok || user.disabled || !isUserRole(user.role)) {
    if (!ok && attempt.failures >= USER_MAX_FAILURES) await attempt.setLock();
    logActivity(actor, { action: 'login_failed', targetId: user._id, targetType: 'adminUser', detail: maskEmail(email) });
    return fail();
  }

  if (user.totp) {
    try {
      await setPendingTwoFactor({ sub: user._id, role: user.role, tv: user.tokenVersion ?? 0, next });
    } catch (err) {
      console.error('[admin/login] pending 2fa failed', err instanceof Error ? err.message : 'unknown');
      return { error: UNAVAILABLE };
    }
    // Give back this (correct) password attempt; guarded so a parallel attempt is never undone.
    if (attempt.counted?._rev) {
      try {
        await adminClient().patch(user._id).ifRevisionId(attempt.counted._rev).inc({ failedLogins: -1 }).commit();
      } catch {
        // Another attempt changed the count meanwhile: keep it.
      }
    }
    if (reserved) await releaseAttempt(ip);
    redirect('/admin/login');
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
    return { error: UNAVAILABLE };
  }
  await clearPendingTwoFactor();
  if (reserved) await releaseAttempt(ip);
  logActivity(actor, { action: 'login' });
  redirect(next);
}

/**
 * Code step (TOTP or a recovery code) after the pending cookie. Same IP
 * guard as the password step; for adminUsers the same per-account counter
 * and lock. The code is single use: the accepted step is stored (and a
 * recovery code removed) with ifRevisionId, so two parallel requests with
 * one code cannot both get in.
 */
export async function verifyTwoFactorAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  if (!isAdminConfigured()) return { error: 'Panel yapılandırılmamış.' };

  const pending = await readPendingTwoFactor();
  if (!pending) {
    await clearPendingTwoFactor();
    redirect('/admin/login?dogrulama=sure');
  }

  const ip = await clientIp();
  const now = new Date();
  const { blockedMinutes: blocked, reserved } = await reserveAttempt(ip, now);
  if (blocked > 0) {
    await sleep(FAILURE_DELAY_MS);
    return { error: `Çok fazla hatalı deneme. ${blocked} dakika sonra tekrar deneyin.` };
  }

  const code = formData.get('code');
  if (typeof code !== 'string' || code.length === 0 || code.length > 40) return fail(CODE_FAILURE);

  /* ── Owner ─────────────────────────────────────────────────────────── */
  if (pending.sub === OWNER_ID) {
    const ownerActor = { id: OWNER_ID, name: ownerDisplayName() };
    if (pending.role !== 'owner' || !pending.pw || pending.pw !== (await ownerFingerprint())) {
      // ADMIN_PASSWORD changed since the password step.
      await clearPendingTwoFactor();
      redirect('/admin/login?dogrulama=sure');
    }
    let doc: Awaited<ReturnType<typeof getOwnerTwoFactorDoc>> = null;
    if (!ownerTwoFactorDisabledByEnv()) {
      try {
        doc = await getOwnerTwoFactorDoc();
      } catch (err) {
        console.error('[admin/login] owner 2fa lookup failed', err instanceof Error ? err.message : 'unknown');
        return { error: UNAVAILABLE };
      }
    }
    let detail = 'İki adımlı doğrulama';
    const active = doc && totpActive(doc) ? doc : null;
    // Turned off between the two steps (doc removed or env set): the password was proven, let the owner in.
    let ownerSlot = false;
    if (active) {
      // Account-wide cap (all IPs together), counted before the code is checked.
      const owner = await reserveOwnerCodeAttempt(now);
      if (owner.blockedMinutes > 0) {
        logActivity(ownerActor, { action: 'login_failed', detail: 'Sahip girişi (doğrulama kodu, çok fazla deneme)' });
        await sleep(FAILURE_DELAY_MS);
        return { error: `Çok fazla hatalı deneme. ${owner.blockedMinutes} dakika sonra tekrar deneyin.` };
      }
      ownerSlot = owner.reserved;
      const match = checkSecondFactor(active, code, recoverySalt(OWNER_ID), now.getTime());
      if (!match) {
        logActivity(ownerActor, { action: 'login_failed', detail: 'Sahip girişi (doğrulama kodu)' });
        return fail(CODE_FAILURE);
      }
      try {
        await adminClient()
          .transaction()
          .patch(active._id, (p) => p.ifRevisionId(active._rev).set(secondFactorPatch(match)))
          .commit({ visibility: 'sync' });
      } catch (err) {
        console.error('[admin/login] owner 2fa update failed', err instanceof Error ? err.message : 'unknown');
        return fail(CODE_FAILURE);
      }
      if (match.kind === 'recovery') detail = `Kurtarma koduyla (kalan ${match.remaining.length})`;
    }
    await clearPendingTwoFactor();
    if (reserved) await releaseAttempt(ip);
    if (ownerSlot) await releaseOwnerCodeAttempt();
    await startSession({ sub: OWNER_ID, role: 'owner', tv: 0, pw: pending.pw });
    logActivity(ownerActor, { action: 'login', detail });
    redirect(pending.next);
  }

  /* ── adminUser ─────────────────────────────────────────────────────── */
  let user: CodeUserDoc | null;
  try {
    user = await adminClient().fetch<CodeUserDoc | null>(CODE_QUERY, { id: pending.sub });
  } catch (err) {
    console.error('[admin/login] user lookup failed', err instanceof Error ? err.message : 'unknown');
    return { error: UNAVAILABLE };
  }
  // Gone, disabled, demoted to no role, or signed out everywhere since the password step.
  if (!user || user.disabled || !isUserRole(user.role) || (user.tokenVersion ?? 0) !== pending.tv) {
    await clearPendingTwoFactor();
    redirect('/admin/login?dogrulama=sure');
  }

  const userId = user._id;
  const role = user.role;
  const actor = { id: userId, name: user.name?.trim() || (user.email ? maskEmail(user.email) : 'Kullanıcı') };
  const codeFailure = (note: string) => {
    logActivity(actor, {
      action: 'login_failed',
      targetId: userId,
      targetType: 'adminUser',
      detail: `${user.email ? maskEmail(user.email) : ''} (${note})`.trim(),
    });
    return fail(CODE_FAILURE);
  };
  if (lockActive(user.lockedUntil, now)) return codeFailure('doğrulama kodu, kilitli');

  const attempt = await countUserAttempt(user, now);
  if (attempt.locked) return codeFailure('doğrulama kodu, kilitli');
  if (attempt.failures > USER_MAX_FAILURES) {
    await attempt.setLock();
    return codeFailure('doğrulama kodu, kilitli');
  }

  // 2FA reset by an admin meanwhile: the password step was proven, finish the login.
  const current: CodeUserDoc = attempt.counted ?? user;
  const rev = current._rev ?? user._rev;
  const needsCode = totpActive(current);
  const match = needsCode ? checkSecondFactor(current, code, recoverySalt(userId), now.getTime()) : null;
  if (needsCode && !match) {
    if (attempt.failures >= USER_MAX_FAILURES) await attempt.setLock();
    return codeFailure('doğrulama kodu');
  }

  try {
    await adminClient()
      .transaction()
      .patch(userId, (p) => {
        const base = rev ? p.ifRevisionId(rev) : p;
        return base
          .set({ lastLoginAt: now.toISOString(), ...(match ? secondFactorPatch(match) : {}) })
          .unset(['failedLogins', 'lockedUntil']);
      })
      .commit({ visibility: 'sync' });
  } catch (err) {
    // 409: the same code was just used by a parallel request.
    console.error('[admin/login] 2fa update failed', err instanceof Error ? err.message : 'unknown');
    return fail(CODE_FAILURE);
  }
  try {
    await startSession({ sub: userId, role, tv: user.tokenVersion ?? 0 });
  } catch (err) {
    console.error('[admin/login] session failed', err instanceof Error ? err.message : 'unknown');
    return { error: UNAVAILABLE };
  }
  await clearPendingTwoFactor();
  if (reserved) await releaseAttempt(ip);
  logActivity(actor, {
    action: 'login',
    detail: match?.kind === 'recovery' ? `Kurtarma koduyla (kalan ${match.remaining.length})` : 'İki adımlı doğrulama',
  });
  redirect(pending.next);
}

/** "Farklı hesapla giriş yap": drops the pending cookie. */
export async function cancelTwoFactorAction(): Promise<void> {
  await clearPendingTwoFactor();
  redirect('/admin/login');
}
