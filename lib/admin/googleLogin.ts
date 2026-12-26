import 'server-only';

import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';

import { getSiteUrl } from '@/lib/siteUrl';
import { transferOrigin } from '@/lib/transfer/shared';

import { logActivity } from './activity';
import { adminClient } from './client';
import { isUserRole, ROLE_LABELS, type AdminUserRole } from './permissions';
import { isAdminConfigured, safeAdminNext } from './session';
import { startSession } from './sessionCookie';
import { clearPendingTwoFactor, setPendingTwoFactor } from './twoFactor';
import { sanitizeEmail, sanitizeName } from './users.shared';

/**
 * "Google ile giriş" (OpenID Connect, authorization code + PKCE).
 *
 * Every account of the company's Google Workspace domain may sign in. An
 * address already in /admin/users keeps its role; any other gets an adminUser
 * document with the role `sender` (file transfers only) on its first visit.
 * A disabled user stays out; a deleted one would come back as a sender.
 */

export const GOOGLE_FLOW_COOKIE = 'f28_admin_google';
export const GOOGLE_FLOW_PATH = '/admin/api/google';
export const GOOGLE_FLOW_TTL_SECONDS = 10 * 60;
const CALLBACK_PATH = '/admin/api/google/callback';
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];
const SKEW_SECONDS = 60;
const DEFAULT_DOMAIN = 'f28.com.tr';

/** `?google=` on /admin/login. */
export const GOOGLE_LOGIN_ERRORS = {
  alan: 'Yalnızca şirketin Google hesaplarıyla girilebilir. Şirket hesabınızı seçin.',
  kapali: 'Bu hesap devre dışı. Yöneticinize başvurun.',
  sure: 'Google girişi tamamlanmadı. Tekrar deneyin.',
  hata: 'Google ile giriş şu an yapılamıyor. Biraz sonra tekrar deneyin.',
} as const;
export type GoogleLoginError = keyof typeof GOOGLE_LOGIN_ERRORS;

export function googleLoginMessage(code: unknown): string | null {
  return typeof code === 'string' && Object.hasOwn(GOOGLE_LOGIN_ERRORS, code) ? GOOGLE_LOGIN_ERRORS[code as GoogleLoginError] : null;
}

interface GoogleConfig {
  clientId: string;
  clientSecret: string;
  domain: string;
}

function googleConfig(): GoogleConfig | null {
  const clientId = process.env.GOOGLE_LOGIN_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_LOGIN_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret || !isAdminConfigured()) return null;
  return { clientId, clientSecret, domain: process.env.GOOGLE_LOGIN_DOMAIN?.trim().toLowerCase() || DEFAULT_DOMAIN };
}

export function isGoogleLoginConfigured(): boolean {
  return googleConfig() !== null;
}

/** Link that starts the sign-in. Use a plain <a>: a prefetch would start a flow of its own. */
export function googleLoginHref(next: string): string {
  return `${GOOGLE_FLOW_PATH}?next=${encodeURIComponent(safeAdminNext(next))}`;
}

/**
 * Origin Google sends the browser back to: the one the visitor is on, if it
 * is ours (each is registered with Google), else null.
 */
export function loginOrigin(host: string | null): string | null {
  if (!host) return null;
  const value = host.toLowerCase();
  if (/^localhost(:\d{1,5})?$/.test(value)) return `http://${value}`;
  return [getSiteUrl(), transferOrigin()].map((u) => new URL(u)).find((u) => u.host === value)?.origin ?? null;
}

/* ── Flow cookie ────────────────────────────────────────────────────────── */

export interface GoogleFlow {
  state: string;
  nonce: string;
  verifier: string;
  next: string;
}

const RANDOM_RE = /^[A-Za-z0-9_-]{43}$/;

export function newGoogleFlow(next: string | null): GoogleFlow {
  const random = () => randomBytes(32).toString('base64url');
  return { state: random(), nonce: random(), verifier: random(), next: safeAdminNext(next) };
}

export function encodeGoogleFlow(flow: GoogleFlow): string {
  return Buffer.from(JSON.stringify(flow)).toString('base64url');
}

export function decodeGoogleFlow(value: string | undefined): GoogleFlow | null {
  if (!value || value.length > 2048) return null;
  try {
    const raw = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as Partial<Record<keyof GoogleFlow, unknown>> | null;
    const { state, nonce, verifier, next } = raw ?? {};
    if (![state, nonce, verifier].every((v) => typeof v === 'string' && RANDOM_RE.test(v))) return null;
    return { state, nonce, verifier, next: safeAdminNext(typeof next === 'string' ? next : null) } as GoogleFlow;
  } catch {
    return null;
  }
}

export function sameState(given: string | null, flow: GoogleFlow): boolean {
  if (!given || !RANDOM_RE.test(given)) return false;
  return timingSafeEqual(Buffer.from(given), Buffer.from(flow.state));
}

export function googleAuthUrl(flow: GoogleFlow, origin: string): string | null {
  const config = googleConfig();
  if (!config) return null;
  const url = new URL(AUTH_URL);
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: `${origin}${CALLBACK_PATH}`,
    response_type: 'code',
    scope: 'openid email profile',
    state: flow.state,
    nonce: flow.nonce,
    code_challenge: createHash('sha256').update(flow.verifier).digest('base64url'),
    code_challenge_method: 'S256',
    prompt: 'select_account',
    // Only narrows Google's account list; the `hd` claim is what counts.
    hd: config.domain,
  }).toString();
  return url.toString();
}

/* ── Identity ───────────────────────────────────────────────────────────── */

export interface GoogleIdentity {
  email: string;
  name: string;
}

/**
 * Claims of an ID token that came straight from Google's token endpoint over
 * TLS (so its signature needs no check, per OpenID Connect Core 3.1.3.7).
 * 'domain' = a genuine Google account from outside the company.
 */
export function readIdToken(
  token: unknown,
  expected: { clientId: string; domain: string; nonce: string },
  now: number = Date.now(),
): GoogleIdentity | 'domain' | null {
  if (typeof token !== 'string') return null;
  let claims: Record<string, unknown>;
  try {
    claims = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8')) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!claims || typeof claims !== 'object') return null;
  if (!ISSUERS.includes(claims.iss as string) || claims.aud !== expected.clientId || claims.nonce !== expected.nonce) return null;
  if (typeof claims.exp !== 'number' || claims.exp + SKEW_SECONDS <= now / 1000) return null;
  // `hd` is set by Google only for Workspace accounts; an address ending in the domain is not proof.
  if (typeof claims.hd !== 'string' || claims.hd.toLowerCase() !== expected.domain) return 'domain';
  const email = sanitizeEmail(claims.email);
  if (typeof email !== 'string' || claims.email_verified !== true) return null;
  const name = sanitizeName(typeof claims.name === 'string' ? claims.name.slice(0, 80) : '');
  return { email, name: typeof name === 'string' ? name : email.split('@')[0].slice(0, 80) };
}

async function exchangeCode(code: string, flow: GoogleFlow, origin: string, config: GoogleConfig): Promise<GoogleIdentity | 'domain' | null> {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: `${origin}${CALLBACK_PATH}`,
      code_verifier: flow.verifier,
    }),
  });
  const body = (await res.json().catch(() => null)) as { id_token?: unknown; error?: unknown } | null;
  if (!res.ok) {
    console.error('[admin/google] token exchange failed', res.status, typeof body?.error === 'string' ? body.error : '');
    return null;
  }
  return readIdToken(body?.id_token, { clientId: config.clientId, domain: config.domain, nonce: flow.nonce });
}

/* ── User ───────────────────────────────────────────────────────────────── */

interface GoogleUserDoc {
  _id: string;
  name?: string;
  email?: string;
  role?: unknown;
  tokenVersion?: number;
  disabled?: boolean;
  totp?: boolean;
}

const USER_QUERY = `*[_type=="adminUser" && _id in path("admin.user.*") && email==$email][0]{_id,name,email,role,tokenVersion,disabled,"totp": totpEnabled == true && defined(totpSecret)}`;

/** The same address always gets the same id, so two first visits at once cannot make two users. */
export function googleUserId(email: string): string {
  const h = createHash('sha256').update(`google-user:${email}`).digest('hex');
  return `admin.user.${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

async function createSender(identity: GoogleIdentity, now: Date): Promise<GoogleUserDoc> {
  const role: AdminUserRole = 'sender';
  const doc = {
    _id: googleUserId(identity.email),
    _type: 'adminUser',
    name: identity.name,
    email: identity.email,
    role,
    // No password: only Google signs this user in until an admin sets one.
    // Starts at the clock, so sessions of a deleted user with this id stay dead.
    tokenVersion: Math.floor(now.getTime() / 1000),
    mustChangePassword: false,
    disabled: false,
    createdAt: now.toISOString(),
    createdBy: { id: 'google', name: 'Google girişi' },
  };
  let stored = (await adminClient().createIfNotExists(doc, { visibility: 'sync' })) as unknown as GoogleUserDoc;
  if (stored.email !== identity.email) {
    // An admin gave the user with this id another address: this is somebody new.
    stored = (await adminClient().createIfNotExists({ ...doc, _id: `admin.user.${randomUUID()}` }, { visibility: 'sync' })) as unknown as GoogleUserDoc;
  }
  logActivity(
    { id: stored._id, name: identity.name },
    { action: 'user_create', targetId: stored._id, targetType: 'adminUser', label: identity.name, detail: `Google ile ilk giriş. Rol: ${ROLE_LABELS[role]}` },
  );
  return stored;
}

/**
 * Finishes the sign-in and sets the cookie. Returns the path to open, or an
 * error code for /admin/login. An account with two-factor authentication
 * still owes its code.
 */
export async function finishGoogleLogin(code: string, flow: GoogleFlow, origin: string): Promise<{ to: string } | { error: GoogleLoginError }> {
  const config = googleConfig();
  if (!config) return { error: 'hata' };
  try {
    const identity = await exchangeCode(code, flow, origin, config);
    if (identity === 'domain') return { error: 'alan' };
    if (!identity) return { error: 'hata' };

    const now = new Date();
    const user = (await adminClient().fetch<GoogleUserDoc | null>(USER_QUERY, { email: identity.email })) ?? (await createSender(identity, now));
    const actor = { id: user._id, name: user.name?.trim() || identity.name };
    if (user.disabled || !isUserRole(user.role)) {
      logActivity(actor, { action: 'login_failed', targetId: user._id, targetType: 'adminUser', detail: 'Google (hesap devre dışı)' });
      return { error: 'kapali' };
    }

    const session = { sub: user._id, role: user.role, tv: user.tokenVersion ?? 0 };
    if (user.totp) {
      await setPendingTwoFactor({ ...session, next: flow.next });
      return { to: '/admin/login' };
    }
    await startSession(session);
    await clearPendingTwoFactor();
    try {
      await adminClient().patch(user._id).set({ lastLoginAt: now.toISOString() }).commit({ visibility: 'async' });
    } catch (err) {
      console.error('[admin/google] lastLoginAt update failed', err instanceof Error ? err.message : 'unknown');
    }
    logActivity(actor, { action: 'login', detail: 'Google' });
    return { to: flow.next };
  } catch (err) {
    console.error('[admin/google] sign-in failed', err instanceof Error ? err.message : 'unknown');
    return { error: 'hata' };
  }
}
