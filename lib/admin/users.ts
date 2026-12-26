import 'server-only';

import { randomUUID } from 'node:crypto';

import { logActivity } from './activity';
import { FORBIDDEN_MESSAGE, type AdminUser } from './auth';
import { adminClient } from './client';
import { assertPrivateId } from './docs';
import { releaseLocksOf } from './locks';
import { generateTempPassword, hashPassword, passwordProblem, verifyPassword } from './password';
import {
  assignableRoles,
  canManageUser,
  isUserRole,
  ROLE_LABELS,
  type AdminUserRole,
  type UserManageAction,
} from './permissions';
import type { ActivityAction } from './types';
import { sanitizeName, sanitizeUserInput, type UserInput, type UserRow } from './users.shared';

/**
 * adminUser CRUD for /admin/users and /admin/profile. Every write checks the
 * management rules against the role stored in the database (never the
 * client), uses ifRevisionId from the fetched document, and logs activity.
 * Nothing returned from here carries passwordHash, tokenVersion or
 * failedLogins: callers only ever get a UserRow.
 */

export const USER_TYPE = 'adminUser';
export const USER_CONFLICT_MESSAGE = 'Kullanıcı başka yerde değişti, yeniden yükleyin.';
export const EMAIL_TAKEN_MESSAGE = 'Bu e-posta başka bir kullanıcıda kayıtlı.';
export const CURRENT_PASSWORD_WRONG = 'Mevcut şifre hatalı.';
const FAILURE_DELAY_MS = 400;

/** Full stored document (server-only; never return it). */
interface UserDoc {
  _id: string;
  _rev: string;
  name?: string;
  email?: string;
  role?: unknown;
  disabled?: boolean;
  lockedUntil?: string;
  lastLoginAt?: string;
  createdAt?: string;
  _createdAt?: string;
  tokenVersion?: number;
  passwordHash?: string;
  /** Projected flag: totpEnabled with a stored secret (the secret itself is never read here). */
  twoFactor?: boolean;
}

type Actor = Pick<AdminUser, 'id' | 'name' | 'role'>;

const TWO_FACTOR_FLAG = '"twoFactor": totpEnabled == true && defined(totpSecret)';
const LIST_QUERY = `*[_type=="adminUser" && _id in path("admin.user.**")] | order(name asc){_id,name,email,role,disabled,lockedUntil,lastLoginAt,createdAt,_createdAt,${TWO_FACTOR_FLAG}}`;
const DOC_QUERY = `*[_id==$id && _type=="adminUser"][0]{_id,_rev,name,email,role,disabled,lockedUntil,lastLoginAt,createdAt,_createdAt,tokenVersion,${TWO_FACTOR_FLAG}}`;
const AUTH_QUERY = `*[_id==$id && _type=="adminUser"][0]{_id,_rev,email,role,tokenVersion,passwordHash}`;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function isConflict(err: unknown): boolean {
  return (err as { statusCode?: number } | null)?.statusCode === 409;
}

/** Commits with the Turkish conflict copy on 409. */
async function commit(run: () => Promise<unknown>): Promise<void> {
  try {
    await run();
  } catch (err) {
    if (isConflict(err)) throw new Error(USER_CONFLICT_MESSAGE);
    throw err;
  }
}

/** Pure: stored document → client-safe row. Copies only whitelisted fields. */
export function toUserRow(doc: Omit<UserDoc, '_rev'> & { _rev?: string }, now: number = Date.now()): UserRow | null {
  if (!doc || typeof doc._id !== 'string' || !isUserRole(doc.role)) return null;
  const lockedUntil = doc.lockedUntil ? Date.parse(doc.lockedUntil) : NaN;
  const row: UserRow = {
    id: doc._id,
    name: doc.name?.trim() || doc.email || 'Kullanıcı',
    email: doc.email ?? '',
    role: doc.role,
    disabled: Boolean(doc.disabled),
    locked: Number.isFinite(lockedUntil) && lockedUntil > now,
    twoFactor: doc.twoFactor === true,
    createdAt: doc.createdAt || doc._createdAt || '',
  };
  if (doc.lastLoginAt) row.lastLoginAt = doc.lastLoginAt;
  return row;
}

function assertManage(actor: Actor, target: { id: string; role: AdminUserRole }, action: UserManageAction): void {
  if (!canManageUser(actor, target, action)) throw new Error(FORBIDDEN_MESSAGE);
}

async function fetchDoc(id: string): Promise<UserDoc & { role: AdminUserRole }> {
  const safeId = assertPrivateId(id, 'admin.user.');
  const doc = await adminClient().fetch<UserDoc | null>(DOC_QUERY, { id: safeId });
  if (!doc || !isUserRole(doc.role)) throw new Error('Kullanıcı bulunamadı.');
  return doc as UserDoc & { role: AdminUserRole };
}

function targetOf(doc: { _id: string; role: AdminUserRole }) {
  return { id: doc._id, role: doc.role };
}

function labelOf(doc: { name?: string; email?: string }): string {
  return doc.name?.trim() || doc.email || 'Kullanıcı';
}

function log(actor: Actor, action: ActivityAction, doc: { _id: string; name?: string; email?: string }, detail?: string) {
  logActivity(actor, { action, targetId: doc._id, targetType: USER_TYPE, label: labelOf(doc), ...(detail ? { detail } : {}) });
}

/* ── Reads ──────────────────────────────────────────────────────────────── */

export async function listUsers(): Promise<UserRow[]> {
  const docs = await adminClient().fetch<UserDoc[]>(LIST_QUERY);
  const now = Date.now();
  return (docs ?? []).map((d) => toUserRow(d, now)).filter((r): r is UserRow => r !== null);
}

/** One user as a UserRow, or null (also for an invalid id). */
export async function getUser(id: string): Promise<UserRow | null> {
  let safeId: string;
  try {
    safeId = assertPrivateId(id, 'admin.user.');
  } catch {
    return null;
  }
  const doc = await adminClient().fetch<UserDoc | null>(DOC_QUERY, { id: safeId });
  return doc ? toUserRow(doc) : null;
}

export async function emailTaken(email: string, exceptId?: string): Promise<boolean> {
  const count = await adminClient().fetch<number>(
    `count(*[_type=="adminUser" && _id in path("admin.user.**") && email==$email && _id != $exceptId])`,
    { email, exceptId: exceptId ?? '' },
  );
  return count > 0;
}

/* ── Writes (managed by users.manage) ───────────────────────────────────── */

export async function createUser(raw: unknown, actor: Actor): Promise<{ id: string; tempPassword: string }> {
  const input = sanitizeUserInput(raw);
  if (typeof input === 'string') throw new Error(input);
  // A new user is never the actor, so only the role rule applies.
  if (!assignableRoles(actor.role).includes(input.role)) throw new Error(FORBIDDEN_MESSAGE);
  assertManage(actor, { id: '__new__', role: input.role }, 'edit');
  if (await emailTaken(input.email)) throw new Error(EMAIL_TAKEN_MESSAGE);

  const id = `admin.user.${randomUUID()}`;
  const tempPassword = generateTempPassword();
  const now = new Date().toISOString();
  const doc = {
    _id: id,
    _type: USER_TYPE,
    name: input.name,
    email: input.email,
    role: input.role,
    passwordHash: await hashPassword(tempPassword),
    tokenVersion: 0,
    mustChangePassword: true,
    disabled: false,
    createdAt: now,
    createdBy: { id: actor.id, name: actor.name },
  };
  await commit(() => adminClient().transaction().create(doc).commit({ visibility: 'sync' }));
  log(actor, 'user_create', doc, `Rol: ${ROLE_LABELS[input.role]}`);
  return { id, tempPassword };
}

const FIELD_LABELS: Record<keyof UserInput, string> = { name: 'ad', email: 'e-posta', role: 'rol' };

export async function updateUser(id: string, raw: unknown, actor: Actor): Promise<UserRow> {
  const input = sanitizeUserInput(raw);
  if (typeof input === 'string') throw new Error(input);
  const doc = await fetchDoc(id);
  assertManage(actor, targetOf(doc), 'edit');

  const changes: Partial<UserInput> = {};
  if (input.name !== (doc.name ?? '')) changes.name = input.name;
  if (input.email !== (doc.email ?? '')) changes.email = input.email;
  if (input.role !== doc.role) {
    assertManage(actor, targetOf(doc), 'role');
    if (!assignableRoles(actor.role).includes(input.role)) throw new Error(FORBIDDEN_MESSAGE);
    changes.role = input.role;
  }
  const row = toUserRow(doc) as UserRow;
  if (Object.keys(changes).length === 0) return row;
  if (changes.email && (await emailTaken(changes.email, doc._id))) throw new Error(EMAIL_TAKEN_MESSAGE);

  await commit(() =>
    adminClient()
      .transaction()
      .patch(doc._id, (p) => p.ifRevisionId(doc._rev).set(changes))
      .commit({ visibility: 'sync' }),
  );
  const fields = (Object.keys(changes) as (keyof UserInput)[]).map((k) => FIELD_LABELS[k]).join(', ');
  const roleNote = changes.role ? ` (rol: ${ROLE_LABELS[doc.role]} → ${ROLE_LABELS[changes.role]})` : '';
  log(actor, 'user_update', { ...doc, ...changes }, `Değişen alanlar: ${fields}${roleNote}`);
  return { ...row, ...changes };
}

/** Disabling (or enabling) also revokes every session of the user. */
export async function setDisabled(id: string, disabled: boolean, actor: Actor): Promise<void> {
  const doc = await fetchDoc(id);
  assertManage(actor, targetOf(doc), 'disable');
  const tv = (doc.tokenVersion ?? 0) + 1;
  await commit(() =>
    adminClient()
      .transaction()
      .patch(doc._id, (p) => p.ifRevisionId(doc._rev).set({ disabled: Boolean(disabled), tokenVersion: tv }))
      .commit({ visibility: 'sync' }),
  );
  if (disabled) {
    try {
      await releaseLocksOf(doc._id);
    } catch (err) {
      console.error('[admin] lock release failed', err instanceof Error ? err.message : 'unknown');
    }
  }
  log(actor, disabled ? 'user_disable' : 'user_enable', doc);
}

/** New one-time password; the user must change it at the next login. Returns it once. */
export async function resetPassword(id: string, actor: Actor): Promise<string> {
  const doc = await fetchDoc(id);
  assertManage(actor, targetOf(doc), 'password');
  const tempPassword = generateTempPassword();
  const passwordHash = await hashPassword(tempPassword);
  const tv = (doc.tokenVersion ?? 0) + 1;
  await commit(() =>
    adminClient()
      .transaction()
      .patch(doc._id, (p) =>
        p
          .ifRevisionId(doc._rev)
          .set({ passwordHash, mustChangePassword: true, tokenVersion: tv })
          .unset(['failedLogins', 'lockedUntil']),
      )
      .commit({ visibility: 'sync' }),
  );
  try {
    await releaseLocksOf(doc._id);
  } catch (err) {
    console.error('[admin] lock release failed', err instanceof Error ? err.message : 'unknown');
  }
  log(actor, 'password_reset', doc);
  return tempPassword;
}

/** Signs the user out everywhere (tokenVersion + 1). Anyone may do this to themselves. */
export async function revokeSessions(id: string, actor: Actor): Promise<{ tokenVersion: number }> {
  const doc = await fetchDoc(id);
  if (actor.id !== doc._id) assertManage(actor, targetOf(doc), 'sessions');
  const tv = (doc.tokenVersion ?? 0) + 1;
  await commit(() =>
    adminClient()
      .transaction()
      .patch(doc._id, (p) => p.ifRevisionId(doc._rev).set({ tokenVersion: tv }))
      .commit({ visibility: 'sync' }),
  );
  log(actor, 'sessions_revoke', doc, actor.id === doc._id ? 'Kendi oturumları' : undefined);
  return { tokenVersion: tv };
}

/** Clears a login lock (lockedUntil + failedLogins). */
export async function unlock(id: string, actor: Actor): Promise<void> {
  const doc = await fetchDoc(id);
  assertManage(actor, targetOf(doc), 'password');
  await commit(() =>
    adminClient()
      .transaction()
      .patch(doc._id, (p) => p.ifRevisionId(doc._rev).unset(['lockedUntil', 'failedLogins']))
      .commit({ visibility: 'sync' }),
  );
  log(actor, 'user_update', doc, 'Giriş kilidi açıldı');
}

/** Permanent: a private document that nothing references. */
export async function deleteUser(id: string, actor: Actor): Promise<void> {
  const doc = await fetchDoc(id);
  assertManage(actor, targetOf(doc), 'delete');
  await commit(() =>
    adminClient()
      .transaction()
      .patch(doc._id, (p) => p.ifRevisionId(doc._rev).set({ disabled: true }))
      .delete(doc._id)
      .commit({ visibility: 'sync' }),
  );
  log(actor, 'user_delete', doc, `Rol: ${ROLE_LABELS[doc.role]}`);
}

/* ── Self service (/admin/profile) ──────────────────────────────────────── */

export async function updateOwnName(actor: Actor, rawName: unknown): Promise<string> {
  if (actor.role === 'owner') throw new Error('Sahip adı ortam değişkeniyle (ADMIN_OWNER_NAME) yönetilir.');
  const name = sanitizeName(rawName);
  if (typeof name !== 'string') throw new Error(name.error);
  const doc = await fetchDoc(actor.id);
  if (doc._id !== actor.id) throw new Error(FORBIDDEN_MESSAGE);
  if (name === (doc.name ?? '')) return name;
  await commit(() =>
    adminClient()
      .transaction()
      .patch(doc._id, (p) => p.ifRevisionId(doc._rev).set({ name }))
      .commit({ visibility: 'sync' }),
  );
  log(actor, 'user_update', { ...doc, name }, 'Değişen alanlar: ad (profil)');
  return name;
}

export type PasswordChangeResult =
  | { ok: true; sub: string; role: AdminUserRole; tokenVersion: number }
  | { ok: false; error: string };

/**
 * Own password change. Verifies the current password (400 ms delay on a
 * miss), checks the new one, then stores the hash, clears
 * mustChangePassword and bumps tokenVersion so every other session ends.
 * The caller re-issues the cookie with the returned tokenVersion.
 */
export async function changeOwnPassword(
  actor: Actor,
  current: unknown,
  next: unknown,
  confirm: unknown,
): Promise<PasswordChangeResult> {
  if (actor.role === 'owner') return { ok: false, error: 'Sahip şifresi ortam değişkeniyle (ADMIN_PASSWORD) yönetilir.' };
  if (typeof current !== 'string' || typeof next !== 'string' || typeof confirm !== 'string') {
    return { ok: false, error: 'Geçersiz form.' };
  }
  const safeId = assertPrivateId(actor.id, 'admin.user.');
  const doc = await adminClient().fetch<UserDoc | null>(AUTH_QUERY, { id: safeId });
  if (!doc || !isUserRole(doc.role)) return { ok: false, error: 'Kullanıcı bulunamadı.' };
  if (!doc.passwordHash) return { ok: false, error: 'Bu hesabın şifresi yok, Google ile giriliyor. Şifre için yöneticinize başvurun.' };

  if (!(await verifyPassword(current, doc.passwordHash))) {
    await sleep(FAILURE_DELAY_MS);
    return { ok: false, error: CURRENT_PASSWORD_WRONG };
  }
  if (next !== confirm) return { ok: false, error: 'Yeni şifreler birbiriyle aynı değil.' };
  const problem = passwordProblem(next, doc.email);
  if (problem) return { ok: false, error: problem };
  if (next === current) return { ok: false, error: 'Yeni şifre mevcut şifreden farklı olmalı.' };

  const passwordHash = await hashPassword(next);
  const tv = (doc.tokenVersion ?? 0) + 1;
  const role = doc.role;
  await commit(() =>
    adminClient()
      .transaction()
      .patch(doc._id, (p) =>
        p.ifRevisionId(doc._rev).set({
          passwordHash,
          passwordChangedAt: new Date().toISOString(),
          mustChangePassword: false,
          tokenVersion: tv,
        }),
      )
      .commit({ visibility: 'sync' }),
  );
  log(actor, 'password_change', { _id: doc._id, name: actor.name, email: doc.email });
  return { ok: true, sub: doc._id, role, tokenVersion: tv };
}
