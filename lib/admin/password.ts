import 'server-only';

import { randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from 'node:crypto';

/**
 * Password hashing for adminUser documents: scrypt (N=16384, r=8, p=1,
 * 64-byte key, 16-byte salt) stored as
 * `scrypt$N$r$p$<salt base64url>$<hash base64url>`.
 * Hashes never leave the server: auth.ts never selects them, and login reads
 * them only inside the server action.
 */

const N = 16384;
const R = 8;
const P = 1;
const KEYLEN = 64;
const SALT_BYTES = 16;
const MAXMEM = 64 * 1024 * 1024;
/** Upper bounds accepted when verifying a stored hash (stops CPU/memory abuse via a crafted doc). */
const MAX_N = 131072;
const MAX_R = 16;
const MAX_P = 4;

export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 256;

function scrypt(password: string, salt: Buffer, keylen: number, options: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCb(password.normalize('NFKC'), salt, keylen, options, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

const B64URL = /^[A-Za-z0-9_-]+$/;

export async function hashPassword(pw: string): Promise<string> {
  if (typeof pw !== 'string' || pw.length === 0 || pw.length > PASSWORD_MAX) throw new Error('Geçersiz şifre.');
  const salt = randomBytes(SALT_BYTES);
  const key = await scrypt(pw, salt, KEYLEN, { N, r: R, p: P, maxmem: MAXMEM });
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

interface ParsedHash {
  n: number;
  r: number;
  p: number;
  salt: Buffer;
  hash: Buffer;
}

/** Parses a stored hash; null for anything malformed or with oversized parameters. */
export function parsePasswordHash(stored: unknown): ParsedHash | null {
  if (typeof stored !== 'string' || stored.length > 400) return null;
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return null;
  const [, nRaw, rRaw, pRaw, saltRaw, hashRaw] = parts;
  if (![nRaw, rRaw, pRaw].every((v) => /^[1-9][0-9]{0,6}$/.test(v))) return null;
  const n = Number(nRaw);
  const r = Number(rRaw);
  const p = Number(pRaw);
  // N must be a power of two between 2^10 and MAX_N.
  if (n < 1024 || n > MAX_N || (n & (n - 1)) !== 0) return null;
  if (r > MAX_R || p > MAX_P) return null;
  if (!B64URL.test(saltRaw) || !B64URL.test(hashRaw)) return null;
  const salt = Buffer.from(saltRaw, 'base64url');
  const hash = Buffer.from(hashRaw, 'base64url');
  if (salt.length < 16 || salt.length > 64) return null;
  if (hash.length < 32 || hash.length > 128) return null;
  return { n, r, p, salt, hash };
}

/** Constant-time check of `pw` against a stored hash; false (never throws) on malformed input. */
export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  if (typeof pw !== 'string' || pw.length === 0 || pw.length > PASSWORD_MAX) return false;
  const parsed = parsePasswordHash(stored);
  if (!parsed) return false;
  try {
    const maxmem = Math.max(MAXMEM, 256 * parsed.n * parsed.r * parsed.p);
    const key = await scrypt(pw, parsed.salt, parsed.hash.length, { N: parsed.n, r: parsed.r, p: parsed.p, maxmem });
    return key.length === parsed.hash.length && timingSafeEqual(key, parsed.hash);
  } catch {
    return false;
  }
}

/** Turkish problem description for a new password, or null when it is acceptable. */
export function passwordProblem(pw: string, email?: string | null): string | null {
  if (typeof pw !== 'string' || pw.length < PASSWORD_MIN) return 'Şifre en az 12 karakter olmalı.';
  if (pw.length > PASSWORD_MAX) return 'Şifre en fazla 256 karakter olabilir.';
  if (email && pw.trim().toLowerCase() === email.trim().toLowerCase()) return 'Şifre e-posta ile aynı olamaz.';
  return null;
}

/** No 0/O, 1/l/I. 56 symbols. */
const TEMP_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

/** 16-character one-time password (unbiased rejection sampling over randomBytes). */
export function generateTempPassword(length = 16): string {
  const limit = 256 - (256 % TEMP_ALPHABET.length);
  let out = '';
  while (out.length < length) {
    for (const byte of randomBytes(length * 2)) {
      if (byte >= limit) continue;
      out += TEMP_ALPHABET[byte % TEMP_ALPHABET.length];
      if (out.length === length) break;
    }
  }
  return out;
}

/**
 * Hash of a discarded random value. Login verifies against it when the
 * e-mail is unknown, so a missing account costs the same scrypt time as a
 * wrong password. (A precomputed constant rather than a lazy hash: same
 * timing, no first-request cost.)
 */
export const DUMMY_HASH =
  'scrypt$16384$8$1$3yir6xNWrl77C783uxzdMg$exTmSwhQR6iufIcwv-YtSKI1qTB1ybhP07qe5ABVK23J3_PtNbfqhtEJwlgCotzB0oHnMy-KFa3waE-Qn1rTDg';
