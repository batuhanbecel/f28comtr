/**
 * Admin session token: base64url(JSON {iat, exp}) + "." + base64url(HMAC-SHA256).
 *
 * Web Crypto only (no node:crypto) so the same code verifies the cookie in
 * proxy.ts and inside server actions / route handlers. Fails closed: without
 * a >=16 char ADMIN_PASSWORD and a >=32 char ADMIN_SESSION_SECRET nothing verifies.
 */

export { ADMIN_COOKIE, ADMIN_THEME_COOKIE } from './constants';
export const SESSION_TTL_SECONDS = 12 * 60 * 60;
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
  return crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
    'verify',
  ]);
}

/** Raw HMAC-SHA256 digest of `data` under `secret`. */
export async function hmacDigest(secret: string, data: string): Promise<Uint8Array> {
  const key = await importKey(secret);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(data)));
}

export async function createSessionToken(now = Date.now()): Promise<{ token: string; expires: Date }> {
  const config = getAdminConfig();
  if (!config) throw new Error('Admin panel is not configured');
  const iat = Math.floor(now / 1000);
  const exp = iat + SESSION_TTL_SECONDS;
  const body = toBase64Url(encoder.encode(JSON.stringify({ iat, exp })));
  const signature = toBase64Url(await hmacDigest(config.secret, body));
  return { token: `${body}.${signature}`, expires: new Date(exp * 1000) };
}

/** True only for an unexpired token signed with the current secret. */
export async function verifySessionToken(token: string | undefined | null, now = Date.now()): Promise<boolean> {
  const config = getAdminConfig();
  if (!config || !token || token.length > 512) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [body, sig] = parts;
  const signature = fromBase64Url(sig);
  if (!signature || signature.length !== 32) return false;
  try {
    const key = await importKey(config.secret);
    // subtle.verify compares in constant time.
    const valid = await crypto.subtle.verify('HMAC', key, signature, encoder.encode(body));
    if (!valid) return false;
    const payloadBytes = fromBase64Url(body);
    if (!payloadBytes) return false;
    const payload = JSON.parse(new TextDecoder().decode(payloadBytes)) as { iat?: unknown; exp?: unknown };
    const nowSec = Math.floor(now / 1000);
    if (typeof payload.iat !== 'number' || typeof payload.exp !== 'number') return false;
    if (payload.iat > nowSec + MAX_SKEW_SECONDS) return false;
    if (payload.exp <= nowSec) return false;
    if (payload.exp - payload.iat > SESSION_TTL_SECONDS) return false;
    return true;
  } catch {
    return false;
  }
}

/**
 * `?next=` after login: only a same-site /admin path (never the login page,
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
    if (path !== '/admin' && !path.startsWith('/admin/')) return '/admin';
    if (path === '/admin/login' || path.startsWith('/admin/login/') || path.startsWith('/admin/api/')) return '/admin';
    return `${path}${url.search}`;
  } catch {
    return '/admin';
  }
}
