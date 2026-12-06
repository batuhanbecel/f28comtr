import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * RFC 6238 TOTP (HMAC-SHA1, 30 s steps, 6 digits) and single-use recovery
 * codes, node:crypto only. Pure: no I/O, no clock unless `now` is omitted.
 * Used by lib/admin/twoFactor.ts for adminUser documents and the owner's
 * private `admin.owner2fa` document.
 */

export const TOTP_PERIOD_SECONDS = 30;
export const TOTP_DIGITS = 6;
/** Accepted clock drift in steps on each side (±30 s). */
export const TOTP_WINDOW = 1;
export const TOTP_ISSUER = 'f/2.8 Panel';
/** 20 random bytes = 160 bits, the RFC 4226 recommendation; 32 base32 characters. */
export const TOTP_SECRET_BYTES = 20;

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** RFC 4648 base32 without padding. */
export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

/** Decodes base32 (case-insensitive, spaces and `=` padding ignored); null for anything invalid. */
export function base32Decode(input: unknown): Buffer | null {
  if (typeof input !== 'string' || input.length > 256) return null;
  const clean = input.replace(/[\s=]/g, '').toUpperCase();
  if (!clean || !/^[A-Z2-7]+$/.test(clean)) return null;
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    value = (value << 5) | B32.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function generateTotpSecret(): string {
  return base32Encode(randomBytes(TOTP_SECRET_BYTES));
}

/** True for a stored secret this module can use (at least 80 bits). */
export function isValidTotpSecret(secret: unknown): secret is string {
  const key = base32Decode(secret);
  return key !== null && key.length >= 10;
}

/** RFC 4226 HOTP value for `counter`. */
export function hotp(key: Uint8Array, counter: number): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(Math.max(0, Math.floor(counter))));
  const h = createHmac('sha1', key).update(msg).digest();
  const off = h[h.length - 1] & 0x0f;
  const bin = ((h[off] & 0x7f) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3];
  return String(bin % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, '0');
}

export function totpStep(now: number = Date.now()): number {
  return Math.floor(now / 1000 / TOTP_PERIOD_SECONDS);
}

/** The code for `secret` at `now` (tests and setup previews); null for a bad secret. */
export function totpCode(secret: string, now: number = Date.now()): string | null {
  const key = base32Decode(secret);
  return key && key.length >= 10 ? hotp(key, totpStep(now)) : null;
}

/** Six digits with spaces/dashes removed, or null. */
export function normalizeTotpCode(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 32) return null;
  const code = raw.replace(/[\s-]/g, '');
  return new RegExp(`^\\d{${TOTP_DIGITS}}$`).test(code) ? code : null;
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/**
 * Checks `code` against `secret` within ±`window` steps of `now`. Steps at or
 * below `lastStep` (the last accepted one) are refused, so a code works once.
 * Returns the matched step (store it as the new lastStep) or null. Every
 * candidate step is compared, in constant time, before answering.
 */
export function verifyTotp(
  secret: unknown,
  code: unknown,
  opts: { now?: number; lastStep?: number | null; window?: number } = {},
): number | null {
  const key = base32Decode(secret);
  const clean = normalizeTotpCode(code);
  if (!key || key.length < 10 || !clean) return null;
  const current = totpStep(opts.now ?? Date.now());
  const window = Math.max(0, Math.min(opts.window ?? TOTP_WINDOW, 2));
  const last = typeof opts.lastStep === 'number' && Number.isFinite(opts.lastStep) ? opts.lastStep : -1;
  let matched: number | null = null;
  for (let d = -window; d <= window; d++) {
    const step = current + d;
    const hit = safeEqual(hotp(key, step), clean);
    if (hit && step > last) matched = step;
  }
  return matched;
}

/** otpauth:// URI for authenticator apps (tapping it on a phone opens the app). */
export function otpauthUri(secret: string, account: string, issuer: string = TOTP_ISSUER): string {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
  const params = new URLSearchParams({
    secret,
    issuer,
    algorithm: 'SHA1',
    digits: String(TOTP_DIGITS),
    period: String(TOTP_PERIOD_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString().replace(/\+/g, '%20')}`;
}

/** `ABCD EFGH …` for reading the secret aloud / typing it by hand. */
export function formatSecret(secret: string): string {
  return secret.replace(/(.{4})(?=.)/g, '$1 ');
}

/* ── Recovery codes ─────────────────────────────────────────────────────── */

export const RECOVERY_CODE_COUNT = 8;
/** No 0/o, 1/l/i: 31 symbols, 12 per code (≈59 bits). */
const RC_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const RC_LENGTH = 12;

function randomCode(): string {
  const limit = 256 - (256 % RC_ALPHABET.length);
  let out = '';
  while (out.length < RC_LENGTH) {
    for (const byte of randomBytes(RC_LENGTH * 2)) {
      if (byte >= limit) continue;
      out += RC_ALPHABET[byte % RC_ALPHABET.length];
      if (out.length === RC_LENGTH) break;
    }
  }
  return `${out.slice(0, 4)}-${out.slice(4, 8)}-${out.slice(8)}`;
}

/** Fresh single-use recovery codes, `xxxx-xxxx-xxxx`. Shown once, stored only hashed. */
export function generateRecoveryCodes(count: number = RECOVERY_CODE_COUNT): string[] {
  const codes = new Set<string>();
  while (codes.size < count) codes.add(randomCode());
  return [...codes];
}

/** Lowercase, separators removed; null unless it has the recovery-code shape. */
export function normalizeRecoveryCode(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 40) return null;
  const code = raw.toLowerCase().replace(/[\s-]/g, '');
  return code.length === RC_LENGTH && [...code].every((c) => RC_ALPHABET.includes(c)) ? code : null;
}

/** sha256 of the normalized code, salted with the owner of the codes (user id or `owner`). */
export function hashRecoveryCode(code: string, salt: string): string {
  const clean = normalizeRecoveryCode(code) ?? code;
  return createHash('sha256').update(`f28-recovery:${salt}:${clean}`).digest('hex');
}

/**
 * Index of the stored hash `raw` matches, or -1. Compares against every
 * stored hash in constant time so the position does not leak.
 */
export function matchRecoveryCode(raw: unknown, hashes: readonly unknown[] | null | undefined, salt: string): number {
  const clean = normalizeRecoveryCode(raw);
  if (!clean || !Array.isArray(hashes)) return -1;
  const given = hashRecoveryCode(clean, salt);
  let found = -1;
  hashes.forEach((h, i) => {
    if (typeof h === 'string' && safeEqual(h, given) && found === -1) found = i;
  });
  return found;
}
