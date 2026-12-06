import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { makeClient, type PatchRecorder } from './sanityMock';

/* ── Mocks (no network, no Sanity writes, no mail) ─────────────────────── */

let sanity = makeClient();
const logActivity = vi.fn();
const sendMail = vi.fn(async () => undefined);
const smtp = { configured: true };
const reserveResetSlot = vi.fn(async () => ({ blockedMinutes: 0, reserved: true }));
const afterQueue: (() => Promise<void>)[] = [];

vi.mock('@/lib/admin/client', () => ({ adminClient: () => sanity.client }));
vi.mock('@/lib/admin/activity', () => ({
  logActivity: (...args: unknown[]) => logActivity(...args),
  SYSTEM_ACTOR: { id: 'system', name: 'Zamanlayıcı' },
}));
vi.mock('next/server', () => ({ after: (fn: () => Promise<void>) => void afterQueue.push(fn) }));
vi.mock('@/lib/contactMail', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/contactMail')>();
  return { ...actual, isSmtpConfigured: () => smtp.configured, sendMail: (...args: unknown[]) => sendMail(...(args as [])) };
});
vi.mock('@/lib/admin/loginGuard', () => ({
  reserveResetSlot: (...args: unknown[]) => reserveResetSlot(...(args as [])),
}));
vi.mock('@/lib/admin/password', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/admin/password')>();
  return { ...actual, hashPassword: vi.fn(async (pw: string) => `scrypt$new$${pw.length}`) };
});

import {
  parseResetToken,
  peekResetToken,
  requestPasswordReset,
  RESET_INVALID_MESSAGE,
  RESET_REQUEST_MESSAGE,
  RESET_TTL_SECONDS,
  resetMail,
  resetPasswordWithToken,
  resetSignatureValid,
  signResetToken,
  SMTP_MISSING_MESSAGE,
  type ResetBinding,
} from '@/lib/admin/passwordReset';

/* ── Fixtures ───────────────────────────────────────────────────────────── */

const USER_ID = 'admin.user.0f8fad5b-d9cb-469f-a165-70867728950e';
const SECRET = 'x'.repeat(48);
const NOW = Date.UTC(2026, 11, 5, 12, 0, 0);
const binding: ResetBinding = { tokenVersion: 3, passwordHash: 'scrypt$old', email: 'ceren@example.com' };

const db = new Map<string, Record<string, unknown>>();

function seed() {
  db.clear();
  db.set(USER_ID, {
    _id: USER_ID,
    _rev: 'r1',
    _type: 'adminUser',
    name: 'Ceren',
    email: 'ceren@example.com',
    role: 'editor',
    tokenVersion: 3,
    passwordHash: 'scrypt$old',
    failedLogins: 4,
    lockedUntil: '2999-01-01T00:00:00Z',
    mustChangePassword: true,
  });
}

function wireFetch() {
  sanity.client.fetch.mockImplementation(async (_q: string, params?: Record<string, string>) => {
    if (params?.id) return db.get(params.id) ? { ...db.get(params.id) } : null;
    if (params?.email) return [...db.values()].find((d) => d.email === params.email) ?? null;
    return null;
  });
}

function patchOps(): PatchRecorder['ops'] {
  const op = sanity.transactions[0]?.ops.find((o) => o[0] === 'patch');
  return (op?.[2] as PatchRecorder['ops']) ?? [];
}

beforeEach(() => {
  sanity = makeClient();
  vi.clearAllMocks();
  afterQueue.length = 0;
  smtp.configured = true;
  seed();
  wireFetch();
  vi.stubEnv('ADMIN_PASSWORD', 'owner-password-1234567890');
  vi.stubEnv('ADMIN_SESSION_SECRET', SECRET);
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://www.f28.com.tr');
});
afterEach(() => {
  vi.unstubAllEnvs();
});

/* ── Token ──────────────────────────────────────────────────────────────── */

describe('reset token', () => {
  it('signs, parses and verifies against the account state', () => {
    const token = signResetToken(USER_ID, binding, SECRET, NOW);
    const payload = parseResetToken(token, NOW);
    expect(payload).toMatchObject({ v: 1, sub: USER_ID, exp: payload!.iat + RESET_TTL_SECONDS });
    expect(resetSignatureValid(token, binding, SECRET)).toBe(true);
    expect(token).not.toContain('scrypt');
  });

  it('expires after 30 minutes', () => {
    const token = signResetToken(USER_ID, binding, SECRET, NOW);
    expect(parseResetToken(token, NOW + 29 * 60_000)).not.toBeNull();
    expect(parseResetToken(token, NOW + 30 * 60_000)).toBeNull();
  });

  it('dies after any password change, session revocation or e-mail change', () => {
    const token = signResetToken(USER_ID, binding, SECRET, NOW);
    expect(resetSignatureValid(token, { ...binding, passwordHash: 'scrypt$new' }, SECRET)).toBe(false);
    expect(resetSignatureValid(token, { ...binding, tokenVersion: 4 }, SECRET)).toBe(false);
    expect(resetSignatureValid(token, { ...binding, email: 'other@example.com' }, SECRET)).toBe(false);
    expect(resetSignatureValid(token, binding, 'y'.repeat(48))).toBe(false);
  });

  it('rejects tampering, bad subjects and a stretched lifetime', () => {
    const token = signResetToken(USER_ID, binding, SECRET, NOW);
    const [body, sig] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url').toString()), exp: 9999999999 })).toString('base64url');
    expect(parseResetToken(`${forged}.${sig}`, NOW)).toBeNull();
    expect(resetSignatureValid(`${body}x.${sig}`, binding, SECRET)).toBe(false);
    expect(() => signResetToken('owner', binding, SECRET, NOW)).toThrow();
    expect(parseResetToken('nope', NOW)).toBeNull();
    expect(parseResetToken(42, NOW)).toBeNull();
  });

  it('the mail carries the site URL link and escapes the name', () => {
    const mail = resetMail('<b>Ceren</b>', 'https://www.f28.com.tr/admin/reset?t=abc');
    expect(mail.text).toContain('https://www.f28.com.tr/admin/reset?t=abc');
    expect(mail.html).not.toContain('<b>Ceren');
    expect(mail.html).toContain('&lt;b&gt;');
  });
});

/* ── Request ────────────────────────────────────────────────────────────── */

describe('requestPasswordReset', () => {
  it('sends one mail (after the response) to an existing, enabled account', async () => {
    const res = await requestPasswordReset(' Ceren@Example.com ', '1.2.3.4');
    expect(res).toEqual({ ok: true, message: RESET_REQUEST_MESSAGE });
    expect(sendMail).not.toHaveBeenCalled();
    await Promise.all(afterQueue.map((fn) => fn()));
    expect(sendMail).toHaveBeenCalledTimes(1);
    const msg = (sendMail.mock.calls[0] as unknown as [{ to: string; text: string }])[0];
    expect(msg.to).toBe('ceren@example.com');
    const link = /https:\/\/www\.f28\.com\.tr\/admin\/reset\?t=(\S+)/.exec(msg.text)!;
    const token = decodeURIComponent(link[1]);
    expect(resetSignatureValid(token, binding, SECRET)).toBe(true);
    expect(reserveResetSlot).toHaveBeenCalledWith('ip', '1.2.3.4');
    expect(reserveResetSlot).toHaveBeenCalledWith('email', 'ceren@example.com');
  });

  it('answers identically for an unknown address and sends nothing', async () => {
    const res = await requestPasswordReset('nobody@example.com', '1.2.3.4');
    expect(res).toEqual({ ok: true, message: RESET_REQUEST_MESSAGE });
    await Promise.all(afterQueue.map((fn) => fn()));
    expect(sendMail).not.toHaveBeenCalled();
    // The per-address counter is reserved either way, so it reveals nothing.
    expect(reserveResetSlot).toHaveBeenCalledWith('email', 'nobody@example.com');
  });

  it('pads both answers to the same minimum time', async () => {
    const t0 = Date.now();
    await requestPasswordReset('nobody@example.com', '1.2.3.4');
    expect(Date.now() - t0).toBeGreaterThanOrEqual(650);
  });

  it('sends nothing to a disabled account and stays silent when the address limit is hit', async () => {
    db.set(USER_ID, { ...db.get(USER_ID)!, disabled: true });
    expect(await requestPasswordReset('ceren@example.com', '1.2.3.4')).toMatchObject({ ok: true });
    db.set(USER_ID, { ...db.get(USER_ID)!, disabled: false });
    reserveResetSlot.mockImplementation(async (...args: unknown[]) =>
      args[0] === 'email' ? { blockedMinutes: 30, reserved: true } : { blockedMinutes: 0, reserved: true },
    );
    expect(await requestPasswordReset('ceren@example.com', '1.2.3.4')).toEqual({ ok: true, message: RESET_REQUEST_MESSAGE });
    await Promise.all(afterQueue.map((fn) => fn()));
    expect(sendMail).not.toHaveBeenCalled();
    reserveResetSlot.mockImplementation(async () => ({ blockedMinutes: 0, reserved: true }));
  });

  it('tells the caller when its IP is over the limit (no lookup)', async () => {
    reserveResetSlot.mockResolvedValueOnce({ blockedMinutes: 12, reserved: true });
    const res = await requestPasswordReset('ceren@example.com', '1.2.3.4');
    expect(res).toMatchObject({ ok: false, error: expect.stringContaining('12 dakika') });
    expect(sanity.client.fetch).not.toHaveBeenCalled();
  });

  it('says SMTP is missing without touching accounts', async () => {
    smtp.configured = false;
    expect(await requestPasswordReset('ceren@example.com', '1.2.3.4')).toEqual({ ok: false, error: SMTP_MISSING_MESSAGE });
    expect(sanity.client.fetch).not.toHaveBeenCalled();
    expect(reserveResetSlot).not.toHaveBeenCalled();
  });

  it('rejects an invalid address before any lookup', async () => {
    expect(await requestPasswordReset('not-an-email', '1.2.3.4')).toMatchObject({ ok: false });
    expect(sanity.client.fetch).not.toHaveBeenCalled();
  });
});

/* ── Reset ──────────────────────────────────────────────────────────────── */

describe('resetPasswordWithToken', () => {
  const NEW = 'brand-new-password-1';

  it('stores a new hash, bumps tokenVersion, clears lock + mustChangePassword, logs password_reset', async () => {
    const token = signResetToken(USER_ID, binding, SECRET);
    expect(await peekResetToken(token)).toEqual({ ok: true, email: 'ceren@example.com' });
    expect(await resetPasswordWithToken(token, NEW, NEW, '1.2.3.4')).toEqual({ ok: true });
    const ops = patchOps();
    expect(ops[0]).toEqual(['ifRevisionId', 'r1']);
    expect(ops.find((o) => o[0] === 'set')?.[1]).toMatchObject({
      passwordHash: `scrypt$new$${NEW.length}`,
      tokenVersion: 4,
      mustChangePassword: false,
    });
    expect(ops.find((o) => o[0] === 'unset')?.[1]).toEqual(['failedLogins', 'lockedUntil']);
    expect(logActivity).toHaveBeenCalledWith(
      expect.objectContaining({ id: USER_ID }),
      expect.objectContaining({ action: 'password_reset', targetId: USER_ID }),
    );
  });

  it('is single use: after the reset the same link no longer verifies', async () => {
    const token = signResetToken(USER_ID, binding, SECRET);
    await resetPasswordWithToken(token, NEW, NEW, '1.2.3.4');
    db.set(USER_ID, { ...db.get(USER_ID)!, passwordHash: `scrypt$new$${NEW.length}`, tokenVersion: 4, _rev: 'r2' });
    expect(await peekResetToken(token)).toEqual({ ok: false });
    expect(await resetPasswordWithToken(token, NEW, NEW, '1.2.3.4')).toEqual({ ok: false, error: RESET_INVALID_MESSAGE, invalid: true });
  });

  it('a parallel use (409) is reported as an invalid link', async () => {
    const token = signResetToken(USER_ID, binding, SECRET);
    sanity.state.commitError = Object.assign(new Error('conflict'), { statusCode: 409 });
    expect(await resetPasswordWithToken(token, NEW, NEW, '1.2.3.4')).toEqual({ ok: false, error: RESET_INVALID_MESSAGE, invalid: true });
    expect(logActivity).not.toHaveBeenCalled();
  });

  it('validates the new password before any write', async () => {
    const token = signResetToken(USER_ID, binding, SECRET);
    expect(await resetPasswordWithToken(token, NEW, 'different-password-1', '1.2.3.4')).toMatchObject({ ok: false });
    expect(await resetPasswordWithToken(token, 'short', 'short', '1.2.3.4')).toMatchObject({ ok: false });
    expect(await resetPasswordWithToken(token, 'ceren@example.com', 'ceren@example.com', '1.2.3.4')).toMatchObject({ ok: false });
    expect(sanity.transactions).toHaveLength(0);
  });

  it('refuses disabled accounts, forged and garbage tokens', async () => {
    const token = signResetToken(USER_ID, binding, SECRET);
    expect(await resetPasswordWithToken('garbage', NEW, NEW, '1.2.3.4')).toMatchObject({ invalid: true });
    expect(await resetPasswordWithToken(signResetToken(USER_ID, binding, 'z'.repeat(48)), NEW, NEW, '1.2.3.4')).toMatchObject({ invalid: true });
    db.set(USER_ID, { ...db.get(USER_ID)!, disabled: true });
    expect(await resetPasswordWithToken(token, NEW, NEW, '1.2.3.4')).toMatchObject({ invalid: true });
    expect(sanity.transactions).toHaveLength(0);
  });
});
