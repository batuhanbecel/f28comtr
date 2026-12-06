import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { makeClient, type PatchRecorder } from './sanityMock';

/* ── Mocks (no network, no Sanity writes) ──────────────────────────────── */

let sanity = makeClient();
const logActivity = vi.fn();
const verifyPassword = vi.fn();
const cookieJar = new Map<string, string>();
const cookieSet = vi.fn((name: string, value: string) => void cookieJar.set(name, value));
const cookieDelete = vi.fn((opts: { name: string }) => void cookieJar.delete(opts.name));

vi.mock('@/lib/admin/client', () => ({ adminClient: () => sanity.client }));
vi.mock('@/lib/admin/activity', () => ({
  logActivity: (...args: unknown[]) => logActivity(...args),
  SYSTEM_ACTOR: { id: 'system', name: 'Zamanlayıcı' },
}));
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (cookieJar.has(name) ? { value: cookieJar.get(name)! } : undefined),
    set: cookieSet,
    delete: cookieDelete,
  }),
  headers: async () => new Headers(),
}));
vi.mock('@/lib/admin/password', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/admin/password')>();
  return { ...actual, verifyPassword: (...args: unknown[]) => verifyPassword(...args) };
});

import type { AdminUser } from '@/lib/admin/auth';
import { PENDING_2FA_COOKIE, verifySessionToken } from '@/lib/admin/session';
import { hashRecoveryCode, totpCode, totpStep } from '@/lib/admin/totp';
import {
  beginTwoFactorSetup,
  checkSecondFactor,
  confirmTwoFactorSetup,
  disableOwnTwoFactor,
  getTwoFactorStatus,
  OWNER_2FA_ID,
  OWNER_2FA_TYPE,
  ownerTwoFactorState,
  readPendingTwoFactor,
  regenerateRecoveryCodes,
  secondFactorPatch,
  setPendingTwoFactor,
  totpActive,
} from '@/lib/admin/twoFactor';

/* ── Fixtures ───────────────────────────────────────────────────────────── */

const USER_ID = 'admin.user.0f8fad5b-d9cb-469f-a165-70867728950e';
const SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const NOW = 1234567890 * 1000;

const editor: AdminUser = { id: USER_ID, name: 'Ceren', email: 'ceren@example.com', role: 'editor', isOwner: false, mustChangePassword: false };
const owner: AdminUser = { id: 'owner', name: 'Sahip', email: null, role: 'owner', isOwner: true, mustChangePassword: false };

const db = new Map<string, Record<string, unknown>>();

function wireFetch() {
  sanity.client.fetch.mockImplementation(async (_q: string, params?: Record<string, string>) => {
    const doc = params?.id ? db.get(params.id) : undefined;
    return doc ? { ...doc } : null;
  });
}

function txPatch(i = 0): { id: string; ops: PatchRecorder['ops'] } {
  const op = sanity.transactions[i]?.ops.find((o) => o[0] === 'patch');
  return { id: op?.[1] as string, ops: (op?.[2] as PatchRecorder['ops']) ?? [] };
}
const setOf = (ops: PatchRecorder['ops']) => (ops.find((o) => o[0] === 'set')?.[1] as Record<string, unknown>) ?? {};
const unsetOf = (ops: PatchRecorder['ops']) => (ops.find((o) => o[0] === 'unset')?.[1] as string[]) ?? [];

beforeEach(() => {
  sanity = makeClient();
  vi.clearAllMocks();
  cookieJar.clear();
  db.clear();
  db.set(USER_ID, { _id: USER_ID, _rev: 'r1', _type: 'adminUser', name: 'Ceren', email: 'ceren@example.com', role: 'editor', tokenVersion: 2, passwordHash: 'scrypt$x' });
  wireFetch();
  vi.stubEnv('ADMIN_PASSWORD', 'owner-password-1234567890');
  vi.stubEnv('ADMIN_SESSION_SECRET', 'x'.repeat(48));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

/* ── Pure checks ────────────────────────────────────────────────────────── */

describe('checkSecondFactor', () => {
  const doc = { totpEnabled: true, totpSecret: SECRET, totpLastStep: 0, totpRecovery: [hashRecoveryCode('abcd-efgh-jkmn', USER_ID), 'other'] };

  it('needs totpEnabled and a valid secret', () => {
    expect(totpActive(doc)).toBe(true);
    expect(totpActive({ ...doc, totpEnabled: false })).toBe(false);
    expect(totpActive({ ...doc, totpSecret: 'short' })).toBe(false);
    expect(totpActive(null)).toBe(false);
    expect(checkSecondFactor({ totpSecret: SECRET }, totpCode(SECRET, NOW), USER_ID, NOW)).toBeNull();
  });

  it('a TOTP code yields its step; reuse of the stored step is refused', () => {
    const code = totpCode(SECRET, NOW)!;
    const m = checkSecondFactor(doc, code, USER_ID, NOW);
    expect(m).toEqual({ kind: 'totp', step: totpStep(NOW) });
    expect(secondFactorPatch(m!)).toEqual({ totpLastStep: totpStep(NOW) });
    expect(checkSecondFactor({ ...doc, totpLastStep: totpStep(NOW) }, code, USER_ID, NOW)).toBeNull();
  });

  it('a recovery code is consumed (single use) and salted per account', () => {
    const m = checkSecondFactor(doc, 'ABCD EFGH JKMN', USER_ID, NOW);
    expect(m).toEqual({ kind: 'recovery', remaining: ['other'] });
    expect(secondFactorPatch(m!)).toEqual({ totpRecovery: ['other'] });
    expect(checkSecondFactor(doc, 'abcd-efgh-jkmn', 'admin.user.someone-else', NOW)).toBeNull();
    expect(checkSecondFactor(doc, 'nonsense', USER_ID, NOW)).toBeNull();
  });
});

/* ── Setup flow (adminUser) ─────────────────────────────────────────────── */

describe('setup (adminUser)', () => {
  it('begin stores only a pending secret and returns it with the otpauth URI', async () => {
    const { secret, uri } = await beginTwoFactorSetup(editor);
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(uri).toContain(`secret=${secret}`);
    expect(uri).toContain('ceren%40example.com');
    const p = txPatch();
    expect(p.id).toBe(USER_ID);
    expect(p.ops[0]).toEqual(['ifRevisionId', 'r1']);
    expect(setOf(p.ops)).toEqual({ totpPendingSecret: secret, totpPendingAt: expect.any(String) });
    expect(setOf(p.ops)).not.toHaveProperty('totpEnabled');
  });

  it('confirm with a valid code enables it and returns 8 codes stored only as hashes', async () => {
    db.set(USER_ID, { ...db.get(USER_ID)!, totpPendingSecret: SECRET, totpPendingAt: new Date(NOW - 60_000).toISOString() });
    const { recoveryCodes } = await confirmTwoFactorSetup(editor, totpCode(SECRET, NOW), NOW);
    expect(recoveryCodes).toHaveLength(8);
    const p = txPatch();
    const set = setOf(p.ops);
    expect(set).toMatchObject({ totpEnabled: true, totpSecret: SECRET, totpLastStep: totpStep(NOW) });
    expect(set.totpRecovery).toEqual(recoveryCodes.map((c) => hashRecoveryCode(c, USER_ID)));
    expect(JSON.stringify(set)).not.toContain(recoveryCodes[0]);
    expect(unsetOf(p.ops)).toEqual(['totpPendingSecret', 'totpPendingAt']);
    expect(logActivity).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'two_factor_enable', targetId: USER_ID }));
  });

  it('confirm refuses a wrong code, an expired setup and an already-enabled account', async () => {
    db.set(USER_ID, { ...db.get(USER_ID)!, totpPendingSecret: SECRET, totpPendingAt: new Date(NOW - 60_000).toISOString() });
    await expect(confirmTwoFactorSetup(editor, '000000', NOW)).rejects.toThrow(/Kod hatalı/);
    db.set(USER_ID, { ...db.get(USER_ID)!, totpPendingAt: new Date(NOW - 16 * 60_000).toISOString() });
    await expect(confirmTwoFactorSetup(editor, totpCode(SECRET, NOW), NOW)).rejects.toThrow(/süresi doldu/);
    db.set(USER_ID, { ...db.get(USER_ID)!, totpEnabled: true, totpSecret: SECRET });
    await expect(beginTwoFactorSetup(editor)).rejects.toThrow(/zaten açık/);
    expect(sanity.transactions).toHaveLength(0);
  });

  it('a user with a temporary password cannot touch 2FA', async () => {
    await expect(beginTwoFactorSetup({ ...editor, mustChangePassword: true })).rejects.toThrow(/şifrenizi değiştirin/);
    expect(sanity.client.fetch).not.toHaveBeenCalled();
  });

  it('a 409 becomes the Turkish conflict message', async () => {
    sanity.state.commitError = Object.assign(new Error('conflict'), { statusCode: 409 });
    await expect(beginTwoFactorSetup(editor)).rejects.toThrow('Ayar başka yerde değişti, sayfayı yenileyin.');
  });

  it('disable and regenerate need the current password', async () => {
    db.set(USER_ID, { ...db.get(USER_ID)!, totpEnabled: true, totpSecret: SECRET, totpRecovery: ['h'] });
    verifyPassword.mockResolvedValue(false);
    await expect(disableOwnTwoFactor(editor, 'wrong')).rejects.toThrow('Mevcut şifre hatalı.');
    await expect(regenerateRecoveryCodes(editor, 'wrong')).rejects.toThrow('Mevcut şifre hatalı.');
    expect(sanity.transactions).toHaveLength(0);

    verifyPassword.mockResolvedValue(true);
    const codes = await regenerateRecoveryCodes(editor, 'right-password');
    expect(codes).toHaveLength(8);
    expect(setOf(txPatch(0).ops).totpRecovery).toEqual(codes.map((c) => hashRecoveryCode(c, USER_ID)));

    await disableOwnTwoFactor(editor, 'right-password');
    expect(unsetOf(txPatch(1).ops)).toEqual(expect.arrayContaining(['totpEnabled', 'totpSecret', 'totpRecovery', 'totpLastStep']));
  });

  it('status reports only enabled / remaining codes', async () => {
    db.set(USER_ID, { ...db.get(USER_ID)!, totpEnabled: true, totpSecret: SECRET, totpRecovery: ['a', 'b', 'c'] });
    const status = await getTwoFactorStatus(editor);
    expect(status).toEqual({ enabled: true, recoveryRemaining: 3 });
    expect(JSON.stringify(status)).not.toContain(SECRET);
  });
});

/* ── Owner (admin.owner2fa) ─────────────────────────────────────────────── */

describe('owner two-factor', () => {
  it('is off when the document is missing', async () => {
    expect(await ownerTwoFactorState()).toBe('off');
  });

  it('is on with an enabled document, off again with ADMIN_OWNER_2FA_DISABLE=1', async () => {
    db.set(OWNER_2FA_ID, { _id: OWNER_2FA_ID, _rev: 'o1', _type: OWNER_2FA_TYPE, totpEnabled: true, totpSecret: SECRET });
    expect(await ownerTwoFactorState()).toBe('on');
    vi.stubEnv('ADMIN_OWNER_2FA_DISABLE', '1');
    expect(await ownerTwoFactorState()).toBe('off');
    expect((await getTwoFactorStatus(owner)).disabledByEnv).toBe(true);
  });

  it('reports error (not off) when Sanity cannot be read', async () => {
    sanity.client.fetch.mockRejectedValueOnce(new Error('down'));
    expect(await ownerTwoFactorState()).toBe('error');
  });

  it('setup creates the private document with only a pending secret', async () => {
    await beginTwoFactorSetup(owner);
    const create = sanity.transactions[0].ops.find((o) => o[0] === 'create')?.[1] as Record<string, unknown>;
    expect(create).toMatchObject({ _id: OWNER_2FA_ID, _type: OWNER_2FA_TYPE, totpPendingSecret: expect.any(String) });
    expect(create).not.toHaveProperty('totpEnabled');
  });

  it('confirm salts recovery codes with "owner"', async () => {
    db.set(OWNER_2FA_ID, {
      _id: OWNER_2FA_ID,
      _rev: 'o1',
      _type: OWNER_2FA_TYPE,
      totpPendingSecret: SECRET,
      totpPendingAt: new Date(NOW - 1000).toISOString(),
    });
    const { recoveryCodes } = await confirmTwoFactorSetup(owner, totpCode(SECRET, NOW), NOW);
    const p = txPatch();
    expect(p.id).toBe(OWNER_2FA_ID);
    expect(setOf(p.ops).totpRecovery).toEqual(recoveryCodes.map((c) => hashRecoveryCode(c, 'owner')));
  });
});

/* ── Pending cookie ─────────────────────────────────────────────────────── */

describe('pending second-factor cookie', () => {
  it('is HttpOnly, SameSite=Strict, path /admin, 5 minutes, and never a session', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    await setPendingTwoFactor({ sub: USER_ID, role: 'editor', tv: 2, next: '/admin/media' });
    const [name, token, opts] = cookieSet.mock.calls[0] as unknown as [string, string, Record<string, unknown>];
    expect(name).toBe(PENDING_2FA_COOKIE);
    expect(opts).toMatchObject({ httpOnly: true, sameSite: 'strict', path: '/admin' });
    expect((opts.expires as Date).getTime()).toBe(NOW + 5 * 60_000);
    expect(await verifySessionToken(token)).toBeNull();
    expect(await readPendingTwoFactor()).toMatchObject({ sub: USER_ID, tv: 2, next: '/admin/media' });

    vi.setSystemTime(NOW + 5 * 60_000 + 1000);
    expect(await readPendingTwoFactor()).toBeNull();
  });
});
