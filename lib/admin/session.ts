/**
 * Admin session token (v2): base64url(JSON SessionPayload) + "." + base64url(HMAC-SHA256).
 *
 * Web Crypto only (no node:crypto) so the same code verifies the cookie in
 * proxy.ts and inside server actions / route handlers. Fails closed: without
 * a >=16 char ADMIN_PASSWORD and a >=32 char ADMIN_SESSION_SECRET nothing verifies.
 */

import { isAdminRole, type AdminRole } from './permissions';

export { ADMIN_COOKIE, ADMIN_THEME_COOKIE } from './constants';
/** Users stay signed in for 30 days: every request re-checks them, so disabling one or raising tokenVersion ends it at once. */
export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
/** The owner's shared password opens everything: 12 hours. */
export const OWNER_SESSION_TTL_SECONDS = 12 * 60 * 60;
const sessionTtl = (role: AdminRole) => (role === 'owner' ? OWNER_SESSION_TTL_SECONDS : SESSION_TTL_SECONDS);
const MIN_SECRET_LENGTH = 32;
const MIN_PASSWORD_LENGTH = 16;
/** Clock skew tolerated for "issued in the future". */
const MAX_SKEW_SECONDS = 60;

export interface AdminConfig {
  password: string;
  secret: string;
}

export function getAdminConfig(): AdminConfig | null {
  const password = process.env.ADMIN_PASSWORD;
  const secret = process.env.ADMIN_SESSION_SECRET;
  if (!password || password.length < MIN_PASSWORD_LENGTH) return null;
  if (!secret || secret.length < MIN_SECRET_LENGTH) return null;
  return { password, secret };
}

export function isAdminConfigured(): boolean {
  return getAdminConfig() !== null;
}

const encoder = new TextEncoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(input: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]*$/.test(input)) return null;
  try {
    const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

function importKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

/** Raw HMAC-SHA256 digest of `data` under `secret`. */
export async function hmacDigest(secret: string, data: string): Promise<Uint8Array> {
  const key = await importKey(secret);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(data)));
}

/** Signed cookie payload (v2). `pw` = owner fingerprint, only on owner tokens. */
export interface SessionPayload {
  v: 2;
  /** 'owner' | 'admin.user.<uuid>' */
  sub: string;
  role: AdminRole;
  /** adminUser.tokenVersion at login; bumping it revokes every session. */
  tv: number;
  pw?: string;
  iat: number;
  exp: number;
}

const SUB_RE = /^admin\.user\.[0-9a-f-]{36}$/;
const MAX_TOKEN_LENGTH = 1024;

function validSub(sub: unknown, role: unknown): boolean {
  if (sub === 'owner') return role === 'owner';
  return typeof sub === 'string' && SUB_RE.test(sub) && role !== 'owner';
}

export async function createSessionToken(
  p: { sub: string; role: AdminRole; tv: number; pw?: string },
  now = Date.now(),
): Promise<{ token: string; expires: Date }> {
  const config = getAdminConfig();
  if (!config) throw new Error('Admin panel is not configured');
  if (!validSub(p.sub, p.role) || !isAdminRole(p.role) || !Number.isInteger(p.tv) || p.tv < 0) {
    throw new Error('Invalid session subject');
  }
  const iat = Math.floor(now / 1000);
  const exp = iat + sessionTtl(p.role);
  const payload: SessionPayload = { v: 2, sub: p.sub, role: p.role, tv: p.tv, ...(p.pw ? { pw: p.pw } : {}), iat, exp };
  const body = toBase64Url(encoder.encode(JSON.stringify(payload)));
  const signature = toBase64Url(await hmacDigest(config.secret, body));
  return { token: `${body}.${signature}`, expires: new Date(exp * 1000) };
}

/**
 * Signature + expiry + shape check only (proxy-safe, no database). Returns
 * the payload, or null for v1 cookies, tampering, expiry or a bad subject.
 * Server code must still call getAdminUser() (lib/admin/auth.ts), which
 * checks the owner fingerprint / user document.
 */
export async function verifySessionToken(token: string | undefined | null, now = Date.now()): Promise<SessionPayload | null> {
  const config = getAdminConfig();
  if (!config || !token || token.length > MAX_TOKEN_LENGTH) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const signature = fromBase64Url(sig);
  if (!signature || signature.length !== 32) return null;
  try {
    const key = await importKey(config.secret);
    // subtle.verify compares in constant time.
    const valid = await crypto.subtle.verify('HMAC', key, signature, encoder.encode(body));
    if (!valid) return null;
    const payloadBytes = fromBase64Url(body);
    if (!payloadBytes) return null;
    const raw = JSON.parse(new TextDecoder().decode(payloadBytes)) as Record<string, unknown> | null;
    if (!raw || typeof raw !== 'object') return null;
    const { v, sub, role, tv, pw, iat, exp } = raw;
    if (v !== 2) return null;
    if (!isAdminRole(role) || !validSub(sub, role)) return null;
    if (typeof tv !== 'number' || !Number.isInteger(tv) || tv < 0) return null;
    if (pw !== undefined && (typeof pw !== 'string' || pw.length > 64)) return null;
    if (typeof iat !== 'number' || typeof exp !== 'number') return null;
    const nowSec = Math.floor(now / 1000);
    if (iat > nowSec + MAX_SKEW_SECONDS) return null;
    if (exp <= nowSec) return null;
    if (exp - iat > sessionTtl(role)) return null;
    return { v: 2, sub: sub as string, role, tv, ...(typeof pw === 'string' ? { pw } : {}), iat, exp };
  } catch {
    return null;
  }
}

/* ── Panel preview marker ─────────────────────────────────────────────── */

/**
 * Set next to Next's draft-mode cookie by the panel's "Önizle"
 * (app/admin/api/preview). Bound to the session cookie it was issued with and
 * short-lived: proxy.ts turns draft mode off again once the marker no longer
 * matches a valid session (logout, expiry, a new login, a changed ADMIN_PASSWORD).
 */
export const PANEL_PREVIEW_COOKIE = 'f28_panel_preview';
export const PANEL_PREVIEW_TTL_SECONDS = 2 * 60 * 60;
/** Next's draft-mode cookie (next/dist/server/api-utils COOKIE_NAME_PRERENDER_BYPASS). */
export const DRAFT_MODE_COOKIE = '__prerender_bypass';
const PANEL_PREVIEW_RE = /^(\d{1,12})\.([A-Za-z0-9_-]{43})$/;

function panelPreviewInput(exp: number, sessionToken: string): string {
  return `panel-preview:${exp}:${sessionToken}`;
}

/** Marker for the current session cookie, or null when the panel is not configured. */
export async function createPanelPreviewMarker(sessionToken: string, now = Date.now()): Promise<string | null> {
  const config = getAdminConfig();
  if (!config || !sessionToken) return null;
  const exp = Math.floor(now / 1000) + PANEL_PREVIEW_TTL_SECONDS;
  return `${exp}.${toBase64Url(await hmacDigest(config.secret, panelPreviewInput(exp, sessionToken)))}`;
}

/** True while the marker is unexpired, was issued for this session cookie, and the session verifies (proxy-safe). */
export async function verifyPanelPreviewMarker(
  marker: string | undefined | null,
  sessionToken: string | undefined | null,
  now = Date.now(),
): Promise<boolean> {
  const config = getAdminConfig();
  if (!config || !marker || !sessionToken) return false;
  const m = PANEL_PREVIEW_RE.exec(marker);
  if (!m) return false;
  const exp = Number(m[1]);
  if (exp <= Math.floor(now / 1000) || exp > Math.floor(now / 1000) + PANEL_PREVIEW_TTL_SECONDS + MAX_SKEW_SECONDS) return false;
  const session = await verifySessionToken(sessionToken, now);
  if (!session) return false;
  if (session.sub === 'owner' && session.pw !== (await ownerFingerprint())) return false;
  const signature = fromBase64Url(m[2]);
  if (!signature || signature.length !== 32) return false;
  try {
    const key = await importKey(config.secret);
    return await crypto.subtle.verify('HMAC', key, signature, encoder.encode(panelPreviewInput(exp, sessionToken)));
  } catch {
    return false;
  }
}

/**
 * Fingerprint of the current ADMIN_PASSWORD carried in owner tokens:
 * changing the env password logs out every owner session.
 */
export async function ownerFingerprint(): Promise<string> {
  const config = getAdminConfig();
  if (!config) throw new Error('Admin panel is not configured');
  return toBase64Url(await hmacDigest(config.secret, `owner-pw:${config.password}`)).slice(0, 16);
}

/**
 * `?next=` after login: only a same-site /admin path or /transfer (never the login page,
 * a protocol-relative URL or a backslash trick). Anything else → /admin.
 */
export function safeAdminNext(next: string | null | undefined): string {
  if (!next || next.length > 512) return '/admin';
  if (!next.startsWith('/') || next.startsWith('//') || next.includes('\\')) return '/admin';
  try {
    const base = 'http://admin.invalid';
    const url = new URL(next, base);
    if (url.origin !== base) return '/admin';
    const path = url.pathname;
    // The send page signs in through the panel (transfer.f28.com.tr).
    if (path === '/transfer') return path;
    if (path !== '/admin' && !path.startsWith('/admin/')) return '/admin';
    if (path === '/admin/login' || path.startsWith('/admin/login/') || path.startsWith('/admin/api/')) return '/admin';
    return `${path}${url.search}`;
  } catch {
    return '/admin';
  }
}

/* ── Pending second factor ──────────────────────────────────────────────── */

/**
 * Short-lived proof that the password step succeeded and a TOTP code is
 * still owed. Not a session: proxy.ts and getAdminUser() never accept it
 * (different cookie, `k: '2fa'`, and the HMAC input is domain-separated with
 * a `2fa-pending.` prefix so a session verifier can never validate it).
 * Cookie: HttpOnly, SameSite=Strict, path /admin, 5 minutes.
 */
export const PENDING_2FA_COOKIE = 'f28_admin_2fa';
export const PENDING_2FA_TTL_SECONDS = 5 * 60;
const MAX_PENDING_LENGTH = 2048;

export interface PendingTwoFactorPayload {
  v: 1;
  k: '2fa';
  sub: string;
  role: AdminRole;
  tv: number;
  /** Owner fingerprint (owner only), re-checked at the code step. */
  pw?: string;
  /** Sanitized `?next=` (safeAdminNext). */
  next: string;
  iat: number;
  exp: number;
}

const pendingInput = (body: string) => `2fa-pending.${body}`;

export async function createPendingTwoFactorToken(
  p: { sub: string; role: AdminRole; tv: number; pw?: string; next: string },
  now = Date.now(),
): Promise<{ token: string; expires: Date }> {
  const config = getAdminConfig();
  if (!config) throw new Error('Admin panel is not configured');
  if (!validSub(p.sub, p.role) || !isAdminRole(p.role) || !Number.isInteger(p.tv) || p.tv < 0) {
    throw new Error('Invalid session subject');
  }
  const iat = Math.floor(now / 1000);
  const exp = iat + PENDING_2FA_TTL_SECONDS;
  const payload: PendingTwoFactorPayload = {
    v: 1,
    k: '2fa',
    sub: p.sub,
    role: p.role,
    tv: p.tv,
    ...(p.pw ? { pw: p.pw } : {}),
    next: safeAdminNext(p.next),
    iat,
    exp,
  };
  const body = toBase64Url(encoder.encode(JSON.stringify(payload)));
  const signature = toBase64Url(await hmacDigest(config.secret, pendingInput(body)));
  return { token: `${body}.${signature}`, expires: new Date(exp * 1000) };
}

/** Signature + expiry + shape. Null for anything else (including a session token). */
export async function verifyPendingTwoFactorToken(
  token: string | undefined | null,
  now = Date.now(),
): Promise<PendingTwoFactorPayload | null> {
  const config = getAdminConfig();
  if (!config || !token || token.length > MAX_PENDING_LENGTH) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const signature = fromBase64Url(sig);
  if (!signature || signature.length !== 32) return null;
  try {
    const key = await importKey(config.secret);
    const valid = await crypto.subtle.verify('HMAC', key, signature, encoder.encode(pendingInput(body)));
    if (!valid) return null;
    const payloadBytes = fromBase64Url(body);
    if (!payloadBytes) return null;
    const raw = JSON.parse(new TextDecoder().decode(payloadBytes)) as Record<string, unknown> | null;
    if (!raw || typeof raw !== 'object') return null;
    const { v, k, sub, role, tv, pw, next, iat, exp } = raw;
    if (v !== 1 || k !== '2fa') return null;
    if (!isAdminRole(role) || !validSub(sub, role)) return null;
    if (typeof tv !== 'number' || !Number.isInteger(tv) || tv < 0) return null;
    if (pw !== undefined && (typeof pw !== 'string' || pw.length > 64)) return null;
    if (typeof next !== 'string' || typeof iat !== 'number' || typeof exp !== 'number') return null;
    const nowSec = Math.floor(now / 1000);
    if (iat > nowSec + MAX_SKEW_SECONDS || exp <= nowSec || exp - iat > PENDING_2FA_TTL_SECONDS) return null;
    return {
      v: 1,
      k: '2fa',
      sub: sub as string,
      role,
      tv,
      ...(typeof pw === 'string' ? { pw } : {}),
      next: safeAdminNext(next),
      iat,
      exp,
    };
  } catch {
    return null;
  }
}
