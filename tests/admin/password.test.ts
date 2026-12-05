import { describe, expect, it } from 'vitest';

import {
  DUMMY_HASH,
  generateTempPassword,
  hashPassword,
  parsePasswordHash,
  passwordProblem,
  verifyPassword,
} from '@/lib/admin/password';

describe('hashPassword / verifyPassword', () => {
  it('round-trips and uses the documented format', async () => {
    const hash = await hashPassword('correct horse battery');
    expect(hash).toMatch(/^scrypt\$16384\$8\$1\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{86}$/);
    expect(await verifyPassword('correct horse battery', hash)).toBe(true);
    expect(await verifyPassword('correct horse batterY', hash)).toBe(false);
  });

  it('salts every hash', async () => {
    const [a, b] = await Promise.all([hashPassword('same password 1'), hashPassword('same password 1')]);
    expect(a).not.toBe(b);
  });

  it('rejects malformed or oversized hashes without throwing', async () => {
    const good = await hashPassword('another password');
    const [, , , , salt, key] = good.split('$');
    const bad = [
      '',
      'plain',
      'bcrypt$10$abc',
      `scrypt$16384$8$1$${salt}`,
      `scrypt$16384$8$1$${salt}$${key}$extra`,
      `scrypt$262144$8$1$${salt}$${key}`, // N > 131072
      `scrypt$16383$8$1$${salt}$${key}`, // not a power of two
      `scrypt$512$8$1$${salt}$${key}`, // too small
      `scrypt$16384$64$1$${salt}$${key}`, // r too large
      `scrypt$16384$8$9$${salt}$${key}`, // p too large
      `scrypt$16384$8$1$${salt}$!!notbase64!!`,
      `scrypt$16384$8$1$AAAA$${key}`, // salt too short
      `scrypt$16384$8$1$${salt}$AAAA`, // hash too short
      `scrypt$-1$8$1$${salt}$${key}`,
    ];
    for (const stored of bad) {
      expect(parsePasswordHash(stored)).toBeNull();
      expect(await verifyPassword('another password', stored)).toBe(false);
    }
    expect(await verifyPassword('another password', undefined as unknown as string)).toBe(false);
  });

  it('rejects empty and over-long passwords', async () => {
    const hash = await hashPassword('a valid password');
    expect(await verifyPassword('', hash)).toBe(false);
    expect(await verifyPassword('x'.repeat(257), hash)).toBe(false);
    await expect(hashPassword('')).rejects.toThrow();
  });

  it('DUMMY_HASH is a well-formed hash that runs the full verify path', async () => {
    expect(parsePasswordHash(DUMMY_HASH)).not.toBeNull();
    expect(await verifyPassword('anything at all', DUMMY_HASH)).toBe(false);
  });
});

describe('passwordProblem', () => {
  it('enforces length and e-mail rules in Turkish', () => {
    expect(passwordProblem('short')).toBe('Şifre en az 12 karakter olmalı.');
    expect(passwordProblem('x'.repeat(257))).toBe('Şifre en fazla 256 karakter olabilir.');
    expect(passwordProblem('Ayse@Example.com', 'ayse@example.com')).toBe('Şifre e-posta ile aynı olamaz.');
    expect(passwordProblem('a long enough pass', 'ayse@example.com')).toBeNull();
    expect(passwordProblem('a long enough pass')).toBeNull();
  });
});

describe('generateTempPassword', () => {
  it('returns 16 unambiguous characters, different each time', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 50; i++) {
      const pw = generateTempPassword();
      expect(pw).toHaveLength(16);
      expect(pw).toMatch(/^[A-HJ-NP-Za-km-z2-9]+$/);
      expect(pw).not.toMatch(/[0O1lI]/);
      seen.add(pw);
    }
    expect(seen.size).toBe(50);
  });
});
