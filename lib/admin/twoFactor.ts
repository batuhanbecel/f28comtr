import 'server-only';

import { cookies } from 'next/headers';

import { logActivity } from './activity';
import { FORBIDDEN_MESSAGE, PASSWORD_PENDING_MESSAGE, passwordMatches, type AdminUser } from './auth';
import { adminClient } from './client';
import { assertPrivateId } from './docs';
import { verifyPassword } from './password';
import { canManageUser, isUserRole, OWNER_ID, type AdminRole } from './permissions';
import {
  createPendingTwoFactorToken,
  PENDING_2FA_COOKIE,
  verifyPendingTwoFactorToken,
  type PendingTwoFactorPayload,
} from './session';
import {
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  isValidTotpSecret,
  matchRecoveryCode,
  normalizeTotpCode,
  otpauthUri,
  verifyTotp,
} from './totp';
import type { ActivityAction } from './types';

/**
 * Two-factor authentication (TOTP, RFC 6238) for the panel.
 *
 * adminUser documents carry the fields below; the env-password owner keeps
 * the same fields in the private document `admin.owner2fa` (type
 * adminOwner2fa). Owner 2FA is active only while that document exists with
 * `totpEnabled` and ADMIN_OWNER_2FA_DISABLE is not "1" — deleting the
 * document (Vision / Sanity API) or setting the env var restores the
 * password-only owner login. Secrets never leave the server except once,
 * during setup, to the account that is enabling it. Recovery codes are
 * stored as salted sha256 hashes and shown once.
 */

export const OWNER_2FA_ID = 'admin.owner2fa';
export const OWNER_2FA_TYPE = 'adminOwner2fa';
/** A started setup must be confirmed with a code within this time. */
export const SETUP_TTL_MS = 15 * 60 * 1000;
export const CODE_WRONG_MESSAGE = 'Kod hatalı. Uygulamadaki güncel kodu girin.';
export const TWO_FACTOR_CONFLICT_MESSAGE = 'Ayar başka yerde değişti, sayfayı yenileyin.';
const FAILURE_DELAY_MS = 400;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Stored second-factor fields (adminUser and admin.owner2fa). Server-only: never return it. */
export interface TotpFields {
  totpEnabled?: boolean;
  totpSecret?: string;
  totpLastStep?: number;
  totpRecovery?: string[];
  totpEnabledAt?: string;
  totpPendingSecret?: string;
  totpPendingAt?: string;
}

export const TOTP_FIELD_NAMES = [
  'totpEnabled',
  'totpSecret',
  'totpLastStep',
  'totpRecovery',
  'totpEnabledAt',
  'totpPendingSecret',
  'totpPendingAt',
] as const;

const TOTP_PROJECTION = TOTP_FIELD_NAMES.join(',');

/** Pure: is a second factor required for this record? */
export function totpActive(doc: TotpFields | null | undefined): boolean {
  return Boolean(doc && doc.totpEnabled === true && isValidTotpSecret(doc.totpSecret));
}

export function ownerTwoFactorDisabledByEnv(): boolean {
  return process.env.ADMIN_OWNER_2FA_DISABLE?.trim() === '1';
}

/** Salt for recovery-code hashes: the account id (`owner` for the owner). */
export function recoverySalt(accountId: string): string {
  return accountId === OWNER_ID ? OWNER_ID : accountId;
}

export type SecondFactorMatch = { kind: 'totp'; step: number } | { kind: 'recovery'; remaining: string[] };

/**
 * Pure: checks a submitted code against a record. Six digits → TOTP (±1
 * step, never at or below totpLastStep); anything else → a recovery code
 * (single use: `remaining` is the list without it). Null when nothing matches.
 */
export function checkSecondFactor(doc: TotpFields, raw: unknown, salt: string, now: number = Date.now()): SecondFactorMatch | null {
  if (!totpActive(doc)) return null;
  if (normalizeTotpCode(raw)) {
    const step = verifyTotp(doc.totpSecret, raw, { now, lastStep: doc.totpLastStep ?? null });
    return step === null ? null : { kind: 'totp', step };
  }
  const hashes = Array.isArray(doc.totpRecovery) ? doc.totpRecovery : [];
  const index = matchRecoveryCode(raw, hashes, salt);
  if (index < 0) return null;
  return { kind: 'recovery', remaining: hashes.filter((_, i) => i !== index) };
}

/** Sanity patch fields for a successful second-factor login. */
export function secondFactorPatch(match: SecondFactorMatch): Record<string, unknown> {
  return match.kind === 'totp' ? { totpLastStep: match.step } : { totpRecovery: match.remaining };
}

/* ── Owner document ─────────────────────────────────────────────────────── */

export interface OwnerTwoFactorDoc extends TotpFields {
  _id: string;
  _rev: string;
}

const OWNER_QUERY = `*[_id==$id && _type=="${OWNER_2FA_TYPE}"][0]{_id,_rev,${TOTP_PROJECTION}}`;

export async function getOwnerTwoFactorDoc(): Promise<OwnerTwoFactorDoc | null> {
  return adminClient().fetch<OwnerTwoFactorDoc | null>(OWNER_QUERY, { id: OWNER_2FA_ID });
}

export type OwnerTwoFactorState = 'off' | 'on' | 'error';

/**
 * Whether the owner login needs a code. 'off' when ADMIN_OWNER_2FA_DISABLE=1
 * or the document is missing / not enabled; 'error' when Sanity cannot be
 * read (the login refuses rather than skipping the factor).
 */
export async function ownerTwoFactorState(): Promise<OwnerTwoFactorState> {
  if (ownerTwoFactorDisabledByEnv()) return 'off';
  try {
    return totpActive(await getOwnerTwoFactorDoc()) ? 'on' : 'off';
  } catch (err) {
    console.error('[admin/twoFactor] owner state failed', err instanceof Error ? err.message : 'unknown');
    return 'error';
  }
}

/* ── Pending cookie (between password and code) ─────────────────────────── */

export async function setPendingTwoFactor(p: { sub: string; role: AdminRole; tv: number; pw?: string; next: string }): Promise<void> {
  const { token, expires } = await createPendingTwoFactorToken(p);
  (await cookies()).set(PENDING_2FA_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/admin',
    expires,
  });
}

export async function readPendingTwoFactor(): Promise<PendingTwoFactorPayload | null> {
  return verifyPendingTwoFactorToken((await cookies()).get(PENDING_2FA_COOKIE)?.value);
}

export async function clearPendingTwoFactor(): Promise<void> {
  (await cookies()).delete({ name: PENDING_2FA_COOKIE, path: '/admin' });
}

/* ── Self service (/admin/profile) ──────────────────────────────────────── */

type Actor = Pick<AdminUser, 'id' | 'name' | 'role' | 'isOwner' | 'mustChangePassword'> & { email?: string | null };

interface UserTotpDoc extends TotpFields {
  _id: string;
  _rev: string;
  name?: string;
  email?: string;
  role?: unknown;
  tokenVersion?: number;
  passwordHash?: string;
}

const USER_QUERY = `*[_id==$id && _type=="adminUser"][0]{_id,_rev,name,email,role,tokenVersion,passwordHash,${TOTP_PROJECTION}}`;

function isConflict(err: unknown): boolean {
  return (err as { statusCode?: number } | null)?.statusCode === 409;
}

async function commit(run: () => Promise<unknown>): Promise<void> {
  try {
    await run();
  } catch (err) {
    if (isConflict(err)) throw new Error(TWO_FACTOR_CONFLICT_MESSAGE);
    throw err;
  }
}

/** The record the actor's second factor lives on (user doc or admin.owner2fa). */
async function loadOwn(actor: Actor): Promise<{ id: string; doc: (TotpFields & { _id: string; _rev: string }) | null; user?: UserTotpDoc }> {
  if (actor.isOwner || actor.id === OWNER_ID) {
    return { id: OWNER_2FA_ID, doc: await getOwnerTwoFactorDoc() };
  }
  const id = assertPrivateId(actor.id, 'admin.user.');
  const user = await adminClient().fetch<UserTotpDoc | null>(USER_QUERY, { id });
  if (!user || user._id !== actor.id || !isUserRole(user.role)) throw new Error('Kullanıcı bulunamadı.');
  return { id, doc: user, user };
}

function assertSelfService(actor: Actor): void {
  if (actor.mustChangePassword) throw new Error(PASSWORD_PENDING_MESSAGE);
}

export interface TwoFactorStatus {
  enabled: boolean;
  recoveryRemaining: number;
  enabledAt?: string;
  /** Owner only: ADMIN_OWNER_2FA_DISABLE=1 is set, so the owner login skips the code. */
  disabledByEnv?: boolean;
}

export async function getTwoFactorStatus(actor: Actor): Promise<TwoFactorStatus> {
  const { doc } = await loadOwn(actor);
  const status: TwoFactorStatus = {
    enabled: totpActive(doc),
    recoveryRemaining: totpActive(doc) && Array.isArray(doc?.totpRecovery) ? doc.totpRecovery.length : 0,
  };
  if (status.enabled && doc?.totpEnabledAt) status.enabledAt = doc.totpEnabledAt;
  if (actor.isOwner) status.disabledByEnv = ownerTwoFactorDisabledByEnv();
  return status;
}

/** Account name shown in the authenticator app. */
function accountLabel(actor: Actor, user?: UserTotpDoc): string {
  if (actor.isOwner) return 'Sahip';
  return user?.email || actor.email || actor.name;
}

/**
 * Starts setup: a fresh secret stored as pending (not active yet). Returns
 * it once with the otpauth:// URI so the user can add it to an app.
 */
export async function beginTwoFactorSetup(actor: Actor): Promise<{ secret: string; uri: string }> {
  assertSelfService(actor);
  const { id, doc, user } = await loadOwn(actor);
  if (totpActive(doc)) throw new Error('İki adımlı doğrulama zaten açık.');
  const secret = generateTotpSecret();
  const pending = { totpPendingSecret: secret, totpPendingAt: new Date().toISOString() };
  const client = adminClient();
  if (doc) {
    await commit(() =>
      client
        .transaction()
        .patch(id, (p) => p.ifRevisionId(doc._rev).set(pending))
        .commit({ visibility: 'sync' }),
    );
  } else {
    // Owner without a document yet: create it holding only the pending secret (not enabled).
    await commit(() => client.transaction().create({ _id: OWNER_2FA_ID, _type: OWNER_2FA_TYPE, ...pending }).commit({ visibility: 'sync' }));
  }
  return { secret, uri: otpauthUri(secret, accountLabel(actor, user)) };
}

/**
 * Confirms setup with a code from the app, then turns 2FA on and returns 8
 * recovery codes (shown once; only their hashes are stored).
 */
export async function confirmTwoFactorSetup(actor: Actor, code: unknown, now: number = Date.now()): Promise<{ recoveryCodes: string[] }> {
  assertSelfService(actor);
  const { id, doc } = await loadOwn(actor);
  if (!doc) throw new Error('Kurulum bulunamadı. Yeniden başlayın.');
  if (totpActive(doc)) throw new Error('İki adımlı doğrulama zaten açık.');
  const startedAt = doc.totpPendingAt ? Date.parse(doc.totpPendingAt) : NaN;
  if (!isValidTotpSecret(doc.totpPendingSecret) || !Number.isFinite(startedAt) || now - startedAt > SETUP_TTL_MS) {
    throw new Error('Kurulumun süresi doldu. Yeniden başlayın.');
  }
  const step = verifyTotp(doc.totpPendingSecret, code, { now });
  if (step === null) {
    await sleep(FAILURE_DELAY_MS);
    throw new Error(CODE_WRONG_MESSAGE);
  }
  const salt = recoverySalt(actor.isOwner ? OWNER_ID : id);
  const recoveryCodes = generateRecoveryCodes();
  const secret = doc.totpPendingSecret as string;
  await commit(() =>
    adminClient()
      .transaction()
      .patch(id, (p) =>
        p
          .ifRevisionId(doc._rev)
          .set({
            totpEnabled: true,
            totpSecret: secret,
            totpLastStep: step,
            totpRecovery: recoveryCodes.map((c) => hashRecoveryCode(c, salt)),
            totpEnabledAt: new Date(now).toISOString(),
          })
          .unset(['totpPendingSecret', 'totpPendingAt']),
      )
      .commit({ visibility: 'sync' }),
  );
  logOwn(actor, 'two_factor_enable', 'İki adımlı doğrulama açıldı');
  return { recoveryCodes };
}

/** Password check for sensitive changes: scrypt for users, ADMIN_PASSWORD for the owner. */
async function confirmPassword(actor: Actor, password: unknown, user?: UserTotpDoc): Promise<void> {
  const ok =
    typeof password === 'string' && password.length > 0 && password.length <= 256
      ? actor.isOwner
        ? await passwordMatches(password)
        : Boolean(user?.passwordHash) && (await verifyPassword(password, user!.passwordHash!))
      : false;
  if (!ok) {
    await sleep(FAILURE_DELAY_MS);
    throw new Error(actor.isOwner ? 'Sahip şifresi hatalı.' : 'Mevcut şifre hatalı.');
  }
}

/** Turns the actor's own 2FA off (password required). */
export async function disableOwnTwoFactor(actor: Actor, password: unknown): Promise<void> {
  assertSelfService(actor);
  const { id, doc, user } = await loadOwn(actor);
  await confirmPassword(actor, password, user);
  if (!doc || !totpActive(doc)) throw new Error('İki adımlı doğrulama zaten kapalı.');
  await commit(() =>
    adminClient()
      .transaction()
      .patch(id, (p) => p.ifRevisionId(doc._rev).unset([...TOTP_FIELD_NAMES]))
      .commit({ visibility: 'sync' }),
  );
  logOwn(actor, 'two_factor_disable', 'İki adımlı doğrulama kapatıldı');
}

/** Replaces every recovery code (password required). Returns the new ones once. */
export async function regenerateRecoveryCodes(actor: Actor, password: unknown): Promise<string[]> {
  assertSelfService(actor);
  const { id, doc, user } = await loadOwn(actor);
  await confirmPassword(actor, password, user);
  if (!doc || !totpActive(doc)) throw new Error('Önce iki adımlı doğrulamayı açın.');
  const salt = recoverySalt(actor.isOwner ? OWNER_ID : id);
  const codes = generateRecoveryCodes();
  await commit(() =>
    adminClient()
      .transaction()
      .patch(id, (p) => p.ifRevisionId(doc._rev).set({ totpRecovery: codes.map((c) => hashRecoveryCode(c, salt)) }))
      .commit({ visibility: 'sync' }),
  );
  logOwn(actor, 'user_update', 'Kurtarma kodları yenilendi');
  return codes;
}

function logOwn(actor: Actor, action: ActivityAction, detail: string): void {
  logActivity(actor, {
    action,
    targetId: actor.isOwner ? OWNER_ID : actor.id,
    targetType: actor.isOwner ? OWNER_2FA_TYPE : 'adminUser',
    label: actor.name,
    detail,
  });
}

/* ── Managed by users.manage (/admin/users/[id]) ────────────────────────── */

/**
 * Removes another user's second factor (lost phone) under the user
 * management rules (`canManageUser(actor, target, '2fa')`) and ends all of
 * their sessions (tokenVersion + 1). Your own 2FA is managed on Profil.
 */
export async function resetUserTwoFactor(targetId: unknown, actor: Pick<AdminUser, 'id' | 'name' | 'role'>): Promise<void> {
  const id = assertPrivateId(targetId, 'admin.user.');
  const doc = await adminClient().fetch<UserTotpDoc | null>(USER_QUERY, { id });
  if (!doc || !isUserRole(doc.role)) throw new Error('Kullanıcı bulunamadı.');
  if (actor.id === doc._id) throw new Error('Kendi iki adımlı doğrulamanızı Profil sayfasından yönetin.');
  if (!canManageUser(actor, { id: doc._id, role: doc.role }, '2fa')) throw new Error(FORBIDDEN_MESSAGE);
  if (!totpActive(doc) && !doc.totpPendingSecret) throw new Error('Bu kullanıcıda iki adımlı doğrulama kapalı.');
  const tv = (doc.tokenVersion ?? 0) + 1;
  await commit(() =>
    adminClient()
      .transaction()
      // "Lost phone" reset: also clear the failure count and any lock so the next password-only login goes through.
      .patch(doc._id, (p) => p.ifRevisionId(doc._rev).set({ tokenVersion: tv }).unset([...TOTP_FIELD_NAMES, 'failedLogins', 'lockedUntil']))
      .commit({ visibility: 'sync' }),
  );
  logActivity(actor, {
    action: 'two_factor_reset',
    targetId: doc._id,
    targetType: 'adminUser',
    label: doc.name?.trim() || doc.email || 'Kullanıcı',
    detail: 'İki adımlı doğrulama sıfırlandı (oturumlar kapatıldı)',
  });
}
