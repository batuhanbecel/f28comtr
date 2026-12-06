import { describe, expect, it } from 'vitest';

import {
  base32Decode,
  base32Encode,
  formatSecret,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  hotp,
  isValidTotpSecret,
  matchRecoveryCode,
  normalizeRecoveryCode,
  normalizeTotpCode,
  otpauthUri,
  RECOVERY_CODE_COUNT,
  totpCode,
  totpStep,
  verifyTotp,
} from '@/lib/admin/totp';

/** RFC 6238 appendix B seed for SHA-1: ASCII "12345678901234567890". */
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890'));

describe('base32', () => {
  it('encodes the RFC 6238 seed and round-trips', () => {
    expect(RFC_SECRET).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(base32Decode(RFC_SECRET)!.toString()).toBe('12345678901234567890');
  });

  it('matches RFC 4648 vectors (without padding)', () => {
    expect(base32Encode(Buffer.from('f'))).toBe('MY');
    expect(base32Encode(Buffer.from('foobar'))).toBe('MZXW6YTBOI');
    expect(base32Decode('mzxw 6ytb oi==')!.toString()).toBe('foobar');
  });

  it('rejects invalid input', () => {
    expect(base32Decode('abc1')).toBeNull();
    expect(base32Decode('')).toBeNull();
    expect(base32Decode(42)).toBeNull();
    expect(base32Decode('A'.repeat(300))).toBeNull();
  });

  it('generates 160-bit secrets', () => {
    const s = generateTotpSecret();
    expect(s).toMatch(/^[A-Z2-7]{32}$/);
    expect(isValidTotpSecret(s)).toBe(true);
    expect(generateTotpSecret()).not.toBe(s);
    expect(isValidTotpSecret('MZXW6YTBOI')).toBe(false); // 6 bytes is too short
  });
});

describe('TOTP (RFC 6238, SHA-1, 6 digits)', () => {
  // Appendix B values truncated to the last 6 digits.
  const vectors: [number, string][] = [
    [59, '287082'],
    [1111111109, '081804'],
    [1111111111, '050471'],
    [1234567890, '005924'],
    [2000000000, '279037'],
    [20000000000, '353130'],
  ];

  it.each(vectors)('T=%i → %s', (t, code) => {
    expect(totpCode(RFC_SECRET, t * 1000)).toBe(code);
    expect(verifyTotp(RFC_SECRET, code, { now: t * 1000 })).toBe(totpStep(t * 1000));
  });

  it('hotp matches RFC 4226 appendix D', () => {
    const key = Buffer.from('12345678901234567890');
    expect([0, 1, 2, 9].map((c) => hotp(key, c))).toEqual(['755224', '287082', '359152', '520489']);
  });

  it('accepts ±1 step of drift and nothing further', () => {
    const now = 1234567890 * 1000;
    const prev = totpCode(RFC_SECRET, now - 30_000)!;
    const next = totpCode(RFC_SECRET, now + 30_000)!;
    const far = totpCode(RFC_SECRET, now - 60_000)!;
    expect(verifyTotp(RFC_SECRET, prev, { now })).toBe(totpStep(now) - 1);
    expect(verifyTotp(RFC_SECRET, next, { now })).toBe(totpStep(now) + 1);
    expect(verifyTotp(RFC_SECRET, far, { now })).toBeNull();
  });

  it('refuses reuse of the last accepted step (and older steps)', () => {
    const now = 1234567890 * 1000;
    const code = totpCode(RFC_SECRET, now)!;
    const step = verifyTotp(RFC_SECRET, code, { now });
    expect(step).not.toBeNull();
    expect(verifyTotp(RFC_SECRET, code, { now, lastStep: step })).toBeNull();
    expect(verifyTotp(RFC_SECRET, code, { now: now + 20_000, lastStep: step })).toBeNull();
    const prev = totpCode(RFC_SECRET, now - 30_000)!;
    expect(verifyTotp(RFC_SECRET, prev, { now, lastStep: step })).toBeNull();
  });

  it('normalizes spaces/dashes and rejects malformed codes', () => {
    const now = 59_000;
    expect(verifyTotp(RFC_SECRET, '287 082', { now })).not.toBeNull();
    expect(verifyTotp(RFC_SECRET, '287-082', { now })).not.toBeNull();
    expect(normalizeTotpCode('12345')).toBeNull();
    expect(normalizeTotpCode('1234567')).toBeNull();
    expect(normalizeTotpCode('12a456')).toBeNull();
    expect(verifyTotp(RFC_SECRET, '000000', { now })).toBeNull();
    expect(verifyTotp('not-base32!', '287082', { now })).toBeNull();
    expect(verifyTotp(RFC_SECRET, 287082, { now })).toBeNull();
  });

  it('clamps an oversized window to 2 steps', () => {
    const now = 1234567890 * 1000;
    const old = totpCode(RFC_SECRET, now - 5 * 30_000)!;
    expect(verifyTotp(RFC_SECRET, old, { now, window: 10 })).toBeNull();
  });
});

describe('otpauth URI', () => {
  it('carries issuer, account and parameters, percent-encoded', () => {
    const uri = otpauthUri('JBSWY3DPEHPK3PXP', 'ada@example.com');
    expect(uri.startsWith('otpauth://totp/f%2F2.8%20Panel:ada%40example.com?')).toBe(true);
    const params = new URL(uri.replace('otpauth://', 'https://')).searchParams;
    expect(params.get('secret')).toBe('JBSWY3DPEHPK3PXP');
    expect(params.get('issuer')).toBe('f/2.8 Panel');
    expect(params.get('algorithm')).toBe('SHA1');
    expect(params.get('digits')).toBe('6');
    expect(params.get('period')).toBe('30');
    expect(uri).not.toContain('+');
  });

  it('groups the secret in fours', () => {
    expect(formatSecret('ABCDEFGHIJ')).toBe('ABCD EFGH IJ');
  });
});

describe('recovery codes', () => {
  it('generates 8 distinct xxxx-xxxx-xxxx codes from an unambiguous alphabet', () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(RECOVERY_CODE_COUNT);
    expect(new Set(codes).size).toBe(RECOVERY_CODE_COUNT);
    for (const c of codes) expect(c).toMatch(/^[a-hjkmnp-z2-9]{4}-[a-hjkmnp-z2-9]{4}-[a-hjkmnp-z2-9]{4}$/);
  });

  it('matches case- and separator-insensitively against salted hashes', () => {
    const codes = generateRecoveryCodes();
    const hashes = codes.map((c) => hashRecoveryCode(c, 'admin.user.x'));
    expect(hashes.every((h) => /^[0-9a-f]{64}$/.test(h))).toBe(true);
    expect(JSON.stringify(hashes)).not.toContain(codes[0].replace(/-/g, ''));
    expect(matchRecoveryCode(codes[3].toUpperCase().replace(/-/g, ' '), hashes, 'admin.user.x')).toBe(3);
    expect(matchRecoveryCode(codes[3], hashes, 'admin.user.other')).toBe(-1);
    expect(matchRecoveryCode('aaaa-aaaa-aaaa', hashes, 'admin.user.x')).toBe(-1);
    expect(matchRecoveryCode(codes[0], null, 'admin.user.x')).toBe(-1);
  });

  it('rejects malformed codes', () => {
    expect(normalizeRecoveryCode('abcd-efgh-jkm')).toBeNull();
    expect(normalizeRecoveryCode('abcd-efgh-jkm0')).toBeNull(); // 0 is not in the alphabet
    expect(normalizeRecoveryCode(123)).toBeNull();
    expect(normalizeRecoveryCode('ABCD EFGH JKMN')).toBe('abcdefghjkmn');
  });
});
