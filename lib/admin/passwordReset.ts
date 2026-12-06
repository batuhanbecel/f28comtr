import 'server-only';

import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { after } from 'next/server';

import { escapeHtml, isSmtpConfigured, sendMail } from '@/lib/contactMail';
import { getSiteUrl } from '@/lib/siteUrl';

import { logActivity } from './activity';
import { adminClient } from './client';
import { releaseLocksOf } from './locks';
import { reserveResetSlot } from './loginGuard';
import { hashPassword, passwordProblem, PASSWORD_MAX } from './password';
import { isUserRole } from './permissions';
import { getAdminConfig } from './session';
import { sanitizeEmail } from './users.shared';

/**
 * "Şifremi unuttum" for adminUser accounts (the env-password owner has no
 * reset). A link token is `base64url(JSON {v,sub,iat,exp,n})` + "." +
 * HMAC-SHA256 under ADMIN_SESSION_SECRET over the body AND the account's
 * current tokenVersion, password-hash fingerprint and e-mail. Those are not
 * in the token, so it dies the moment it is used (new hash + tokenVersion),
 * on any other password change or session revocation, or when the e-mail
 * changes. 30 minutes. The answer to a request never depends on whether the
 * address exists: same message, the e-mail goes out in after(), and the
 * response is padded to a fixed minimum time.
 */

export const RESET_TTL_SECONDS = 30 * 60;
export const RESET_REQUEST_MESSAGE =
  'Bu adres bir panel hesabına kayıtlıysa birkaç dakika içinde bir sıfırlama bağlantısı gönderilir. Bağlantı 30 dakika geçerlidir.';
export const RESET_INVALID_MESSAGE = 'Bağlantı geçersiz ya da süresi dolmuş. Yeni bir bağlantı isteyin.';
export const SMTP_MISSING_MESSAGE =
  'E-posta gönderimi yapılandırılmamış, bu yüzden şifre sıfırlama şu an kullanılamıyor. Bir yöneticiden geçici şifre isteyin.';
export const NOT_CONFIGURED_MESSAGE = 'Panel yapılandırılmamış.';
/** Every request answer takes at least this long (hides the lookup and token work). */
export const MIN_REQUEST_MS = 700;

const SUB_RE = /^admin\.user\.[0-9a-f-]{36}$/;
const MAX_TOKEN_LENGTH = 600;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/* ── Token (pure) ───────────────────────────────────────────────────────── */

export interface ResetBinding {
  tokenVersion: number;
  passwordHash: string;
  email: string;
}

export interface ResetPayload {
  v: 1;
  sub: string;
  iat: number;
  exp: number;
  n: string;
}

function bindingString(b: ResetBinding): string {
  const fp = createHash('sha256').update(b.passwordHash).digest('hex').slice(0, 32);
  return `${b.tokenVersion}:${fp}:${b.email.trim().toLowerCase()}`;
}

function signature(body: string, binding: ResetBinding, secret: string): Buffer {
  return createHmac('sha256', secret).update(`pwreset.${body}.${bindingString(binding)}`).digest();
}

export function signResetToken(sub: string, binding: ResetBinding, secret: string, now: number = Date.now()): string {
  if (!SUB_RE.test(sub)) throw new Error('Invalid reset subject');
  const iat = Math.floor(now / 1000);
  const payload: ResetPayload = { v: 1, sub, iat, exp: iat + RESET_TTL_SECONDS, n: randomBytes(9).toString('base64url') };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${signature(body, binding, secret).toString('base64url')}`;
}

/** Shape and expiry only (the signature needs the account): payload or null. */
export function parseResetToken(token: unknown, now: number = Date.now()): ResetPayload | null {
  if (typeof token !== 'string' || token.length > MAX_TOKEN_LENGTH) return null;
  const parts = token.split('.');
  if (parts.length !== 2 || !/^[A-Za-z0-9_-]+$/.test(parts[0]) || !/^[A-Za-z0-9_-]{43}$/.test(parts[1])) return null;
  try {
    const raw = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as Record<string, unknown> | null;
    if (!raw || typeof raw !== 'object') return null;
    const { v, sub, iat, exp, n } = raw;
    if (v !== 1 || typeof sub !== 'string' || !SUB_RE.test(sub) || typeof n !== 'string') return null;
    if (typeof iat !== 'number' || typeof exp !== 'number' || exp - iat !== RESET_TTL_SECONDS) return null;
    const nowSec = Math.floor(now / 1000);
    if (iat > nowSec + 60 || exp <= nowSec) return null;
    return { v: 1, sub, iat, exp, n };
  } catch {
    return null;
  }
}

/** Constant-time signature check against the account's current state. */
export function resetSignatureValid(token: string, binding: ResetBinding, secret: string): boolean {
  const [body, sig] = token.split('.');
  if (!body || !sig) return false;
  const given = Buffer.from(sig, 'base64url');
  const expected = signature(body, binding, secret);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/* ── Account lookups ────────────────────────────────────────────────────── */

interface ResetUserDoc {
  _id: string;
  _rev?: string;
  name?: string;
  email?: string;
  role?: unknown;
  disabled?: boolean;
  tokenVersion?: number;
  passwordHash?: string;
}

const FIELDS = '{_id,_rev,name,email,role,disabled,tokenVersion,passwordHash}';
const BY_EMAIL = `*[_type=="adminUser" && _id in path("admin.user.*") && email==$email][0]${FIELDS}`;
const BY_ID = `*[_id==$id && _type=="adminUser"][0]${FIELDS}`;

type Eligible = ResetUserDoc & { passwordHash: string; email: string };

function eligible(doc: ResetUserDoc | null | undefined): doc is Eligible {
  return Boolean(
    doc &&
      SUB_RE.test(doc._id) &&
      !doc.disabled &&
      isUserRole(doc.role) &&
      typeof doc.passwordHash === 'string' &&
      doc.passwordHash.length > 0 &&
      typeof doc.email === 'string' &&
      doc.email.length > 0,
  );
}

function bindingOf(doc: Eligible): ResetBinding {
  return { tokenVersion: doc.tokenVersion ?? 0, passwordHash: doc.passwordHash, email: doc.email };
}

/** Runs `fn` after the response (a direct call outside a request scope). Never throws. */
function deliver(fn: () => Promise<void>): void {
  const run = async () => {
    try {
      await fn();
    } catch (err) {
      console.error('[admin/passwordReset] mail failed', err instanceof Error ? err.message : 'unknown');
    }
  };
  try {
    after(run);
  } catch {
    void run();
  }
}

export function resetLink(token: string): string {
  return `${getSiteUrl()}/admin/reset?t=${encodeURIComponent(token)}`;
}

/** Plain-text + HTML body of the reset e-mail (pure). */
export function resetMail(name: string, url: string): { subject: string; text: string; html: string } {
  const hello = name ? `Merhaba ${name},` : 'Merhaba,';
  const text = [
    hello,
    '',
    'f/2.8 Panel şifrenizi sıfırlamak için bu bağlantıyı 30 dakika içinde açın:',
    url,
    '',
    'Bağlantı bir kez kullanılabilir. Bu isteği siz yapmadıysanız bu e-postayı yok sayın; şifreniz değişmez.',
  ].join('\n');
  const html =
    `<p>${escapeHtml(hello)}</p>` +
    '<p>f/2.8 Panel şifrenizi sıfırlamak için bu bağlantıyı 30 dakika içinde açın:</p>' +
    `<p><a href="${escapeHtml(url)}">Şifremi sıfırla</a></p>` +
    `<p style="color:#666">${escapeHtml(url)}</p>` +
    '<p>Bağlantı bir kez kullanılabilir. Bu isteği siz yapmadıysanız bu e-postayı yok sayın; şifreniz değişmez.</p>';
  return { subject: 'f/2.8 Panel: şifre sıfırlama', text, html };
}

/* ── Request ────────────────────────────────────────────────────────────── */

export type ResetRequestResult = { ok: true; message: string } | { ok: false; error: string };

async function padFrom(started: number): Promise<void> {
  const left = MIN_REQUEST_MS - (Date.now() - started);
  if (left > 0) await sleep(left);
}

/**
 * Sends a reset link when `rawEmail` belongs to an enabled adminUser. The
 * answer is identical (message and minimum time) whether or not it does.
 * Rate limits: RESET_IP_LIMIT per IP (told to the caller) and
 * RESET_EMAIL_LIMIT per address (silent, so it reveals nothing).
 */
export async function requestPasswordReset(rawEmail: unknown, ip: string): Promise<ResetRequestResult> {
  const started = Date.now();
  const config = getAdminConfig();
  if (!config) return { ok: false, error: NOT_CONFIGURED_MESSAGE };
  if (!isSmtpConfigured()) return { ok: false, error: SMTP_MISSING_MESSAGE };

  const email = sanitizeEmail(rawEmail);
  if (typeof email !== 'string') return { ok: false, error: email.error };

  const ipSlot = await reserveResetSlot('ip', ip);
  if (ipSlot.blockedMinutes > 0) {
    await padFrom(started);
    return { ok: false, error: `Çok fazla istek. ${ipSlot.blockedMinutes} dakika sonra tekrar deneyin.` };
  }

  try {
    const emailSlot = await reserveResetSlot('email', email);
    const doc = await adminClient().fetch<ResetUserDoc | null>(BY_EMAIL, { email });
    if (emailSlot.blockedMinutes === 0 && eligible(doc)) {
      const token = signResetToken(doc._id, bindingOf(doc), config.secret);
      const mail = resetMail(doc.name?.trim() ?? '', resetLink(token));
      const to = doc.email;
      deliver(() => sendMail({ to, fromName: 'f/2.8 Panel', ...mail }));
    }
  } catch (err) {
    console.error('[admin/passwordReset] request failed', err instanceof Error ? err.message : 'unknown');
  }
  await padFrom(started);
  return { ok: true, message: RESET_REQUEST_MESSAGE };
}

/* ── Reset ──────────────────────────────────────────────────────────────── */

/** For the /admin/reset page: is the link still good? Returns the e-mail for the password-manager hint. */
export async function peekResetToken(token: unknown): Promise<{ ok: true; email: string } | { ok: false }> {
  const config = getAdminConfig();
  const payload = parseResetToken(token);
  if (!config || !payload) return { ok: false };
  try {
    const doc = await adminClient().fetch<ResetUserDoc | null>(BY_ID, { id: payload.sub });
    if (!eligible(doc) || !resetSignatureValid(token as string, bindingOf(doc), config.secret)) return { ok: false };
    return { ok: true, email: doc.email };
  } catch (err) {
    console.error('[admin/passwordReset] peek failed', err instanceof Error ? err.message : 'unknown');
    return { ok: false };
  }
}

export type ResetResult = { ok: true } | { ok: false; error: string; invalid?: boolean };

/**
 * Sets a new password from a reset link: new scrypt hash, tokenVersion + 1
 * (every session ends and the link dies), failedLogins / lockedUntil and
 * mustChangePassword cleared. Two-factor settings stay as they are.
 */
export async function resetPasswordWithToken(token: unknown, next: unknown, confirm: unknown, ip: string): Promise<ResetResult> {
  const config = getAdminConfig();
  if (!config) return { ok: false, error: NOT_CONFIGURED_MESSAGE };
  const payload = parseResetToken(token);
  if (!payload) return { ok: false, error: RESET_INVALID_MESSAGE, invalid: true };
  if (typeof next !== 'string' || typeof confirm !== 'string' || next.length > PASSWORD_MAX) {
    return { ok: false, error: 'Geçersiz form.' };
  }
  if (next !== confirm) return { ok: false, error: 'Yeni şifreler birbiriyle aynı değil.' };
  const shape = passwordProblem(next);
  if (shape) return { ok: false, error: shape };

  const slot = await reserveResetSlot('ip', ip);
  if (slot.blockedMinutes > 0) {
    return { ok: false, error: `Çok fazla istek. ${slot.blockedMinutes} dakika sonra tekrar deneyin.` };
  }

  const client = adminClient();
  const doc = await client.fetch<ResetUserDoc | null>(BY_ID, { id: payload.sub });
  if (!eligible(doc) || !doc._rev || !resetSignatureValid(token as string, bindingOf(doc), config.secret)) {
    return { ok: false, error: RESET_INVALID_MESSAGE, invalid: true };
  }
  const problem = passwordProblem(next, doc.email);
  if (problem) return { ok: false, error: problem };

  const passwordHash = await hashPassword(next);
  const tv = (doc.tokenVersion ?? 0) + 1;
  const rev = doc._rev;
  try {
    await client
      .transaction()
      .patch(doc._id, (p) =>
        p
          .ifRevisionId(rev)
          .set({ passwordHash, passwordChangedAt: new Date().toISOString(), mustChangePassword: false, tokenVersion: tv })
          .unset(['failedLogins', 'lockedUntil']),
      )
      .commit({ visibility: 'sync' });
  } catch (err) {
    // 409: the account changed meanwhile (e.g. the same link used twice at once).
    if ((err as { statusCode?: number } | null)?.statusCode === 409) {
      return { ok: false, error: RESET_INVALID_MESSAGE, invalid: true };
    }
    throw err;
  }
  try {
    await releaseLocksOf(doc._id);
  } catch (err) {
    console.error('[admin] lock release failed', err instanceof Error ? err.message : 'unknown');
  }
  const label = doc.name?.trim() || doc.email;
  logActivity(
    { id: doc._id, name: label },
    { action: 'password_reset', targetId: doc._id, targetType: 'adminUser', label, detail: 'E-postadaki bağlantıyla' },
  );
  return { ok: true };
}
