import 'server-only';

import { timingSafeEqual } from 'node:crypto';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';

import { adminClient } from './client';
import { can, capabilitiesFor, isUserRole, OWNER_ID, type AdminRole, type Capability } from './permissions';
import { ADMIN_COOKIE, getAdminConfig, hmacDigest, isAdminConfigured, ownerFingerprint, verifySessionToken } from './session';
import type { AdminUserPublic } from './types';

/**
 * Signed-in panel user. Never holds the password hash or any token, so it is
 * safe to pass through `toPublicUser` into client props.
 */
export interface AdminUser {
  id: string;
  name: string;
  email: string | null;
  role: AdminRole;
  isOwner: boolean;
  mustChangePassword: boolean;
}

export const FORBIDDEN_MESSAGE = 'Bu işlem için yetkiniz yok.';

export function ownerDisplayName(): string {
  return process.env.ADMIN_OWNER_NAME?.trim().slice(0, 80) || 'Sahip';
}

interface SessionUserDoc {
  _id: string;
  name?: string;
  email?: string;
  role?: unknown;
  disabled?: boolean;
  tokenVersion?: number;
  mustChangePassword?: boolean;
}

const USER_QUERY = `*[_id==$id && _type=="adminUser"][0]{_id,name,email,role,disabled,tokenVersion,mustChangePassword}`;

/**
 * The user behind the session cookie, re-validated on every request
 * (memoized per request). Owner: token fingerprint must match the current
 * ADMIN_PASSWORD. Users: the document must exist, be enabled, carry the same
 * tokenVersion and a valid role — the role always comes from the database.
 */
export const getAdminUser = cache(async (): Promise<AdminUser | null> => {
  if (!isAdminConfigured()) return null;
  const payload = await verifySessionToken((await cookies()).get(ADMIN_COOKIE)?.value);
  if (!payload) return null;

  if (payload.sub === OWNER_ID) {
    if (payload.role !== 'owner' || !payload.pw || payload.pw !== (await ownerFingerprint())) return null;
    return { id: OWNER_ID, name: ownerDisplayName(), email: null, role: 'owner', isOwner: true, mustChangePassword: false };
  }

  let doc: SessionUserDoc | null;
  try {
    doc = await adminClient().fetch<SessionUserDoc | null>(USER_QUERY, { id: payload.sub });
  } catch (err) {
    console.error('[admin/auth] user lookup failed', err instanceof Error ? err.message : 'unknown');
    return null;
  }
  if (!doc || doc.disabled) return null;
  if ((doc.tokenVersion ?? 0) !== payload.tv) return null;
  if (!isUserRole(doc.role)) return null;
  return {
    id: doc._id,
    name: doc.name?.trim() || doc.email || 'Kullanıcı',
    email: doc.email ?? null,
    role: doc.role,
    isOwner: false,
    mustChangePassword: Boolean(doc.mustChangePassword),
  };
});

/** True when the request carries a valid, still-authorized session. */
export async function hasAdminSession(): Promise<boolean> {
  return (await getAdminUser()) !== null;
}

/** Paths a user with a temporary password may still open. */
function allowedWhilePasswordPending(path: string): boolean {
  return path === '/admin/profile' || path.startsWith('/admin/profile/');
}

/**
 * Sends a user with `mustChangePassword` to the profile page. Uses the
 * `x-admin-path` request header set by proxy.ts (absent → no redirect).
 */
export async function enforcePasswordChange(user: AdminUser): Promise<void> {
  if (!user.mustChangePassword) return;
  const path = (await headers()).get('x-admin-path');
  if (path && !allowedWhilePasswordPending(path)) redirect('/admin/profile?zorunlu=1');
}

/**
 * Gate for every admin page loader and server action. Never rely on the
 * proxy alone: server actions are POSTs that a proxy matcher change could
 * silently stop covering.
 */
export async function requireAdmin(): Promise<AdminUser> {
  const user = await getAdminUser();
  if (!user) redirect('/admin/login');
  await enforcePasswordChange(user);
  return user;
}

/** Page gate: a signed-in user without `cap` lands on /admin/denied. */
export async function requireCapability(cap: Capability): Promise<AdminUser> {
  const user = await requireAdmin();
  if (!can(user.role, cap)) redirect('/admin/denied');
  return user;
}

export const PASSWORD_PENDING_MESSAGE = 'Devam etmeden önce Profil sayfasından şifrenizi değiştirin.';

/**
 * Action gate (call inside try so it returns as {ok:false,error}). A user who
 * still has a temporary password can run no capability-gated action: the
 * x-admin-path redirect only covers page loads, and a server action can be
 * posted to any URL (the profile actions don't call assertCan).
 */
export function assertCan(user: AdminUser, cap: Capability): void {
  if (user.mustChangePassword) throw new Error(PASSWORD_PENDING_MESSAGE);
  if (!can(user.role, cap)) throw new Error(FORBIDDEN_MESSAGE);
}

/** Route-handler variant: no redirect, the caller answers 401/403. */
export async function isAdminRequest(): Promise<AdminUser | null> {
  return getAdminUser();
}

export function toPublicUser(u: AdminUser): AdminUserPublic {
  return { id: u.id, name: u.name, email: u.email, role: u.role, isOwner: u.isOwner, caps: capabilitiesFor(u.role) };
}

/**
 * Owner password check (blank e-mail on the login form). Constant-time:
 * compare HMAC digests (always 32 bytes) so neither length nor content leaks.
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
