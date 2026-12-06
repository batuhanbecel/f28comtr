import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { makeClient, type PatchRecorder } from './sanityMock';

/* ── Mocks (no network, no Sanity writes) ──────────────────────────────── */

let sanity = makeClient();
const logActivity = vi.fn();
const verifyPassword = vi.fn();
const reserveAttempt = vi.fn(async () => ({ blockedMinutes: 0, reserved: true }));
const releaseAttempt = vi.fn(async () => undefined);
const reserveOwnerCodeAttempt = vi.fn(async () => ({ blockedMinutes: 0, reserved: true }));
const releaseOwnerCodeAttempt = vi.fn(async () => undefined);
const cookieJar = new Map<string, string>();
const cookieSet = vi.fn((name: string, value: string) => void cookieJar.set(name, value));
const cookieDelete = vi.fn((opts: { name: string }) => void cookieJar.delete(opts.name));

vi.mock('@/lib/admin/client', () => ({ adminClient: () => sanity.client }));
vi.mock('@/lib/admin/activity', () => ({
  logActivity: (...args: unknown[]) => logActivity(...args),
  maskEmail: (e: string) => `${e[0]}***`,
  SYSTEM_ACTOR: { id: 'system', name: 'Zamanlayıcı' },
}));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT:${to}`);
  },
}));
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (cookieJar.has(name) ? { value: cookieJar.get(name)! } : undefined),
    set: cookieSet,
    delete: cookieDelete,
  }),
  headers: async () => new Headers(),
}));
vi.mock('@/lib/admin/loginGuard', () => ({
  clientIp: async () => '1.2.3.4',
  reserveAttempt: (...args: unknown[]) => reserveAttempt(...(args as [])),
  releaseAttempt: (...args: unknown[]) => releaseAttempt(...(args as [])),
  reserveOwnerCodeAttempt: (...args: unknown[]) => reserveOwnerCodeAttempt(...(args as [])),
  releaseOwnerCodeAttempt: () => releaseOwnerCodeAttempt(),
}));
vi.mock('@/lib/admin/password', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/admin/password')>();
  return { ...actual, verifyPassword: (...args: unknown[]) => verifyPassword(...args) };
});

import { loginAction, verifyTwoFactorAction } from '@/app/admin/login/actions';
import { ADMIN_COOKIE, PENDING_2FA_COOKIE, verifySessionToken } from '@/lib/admin/session';
import { hashRecoveryCode, totpCode, totpStep } from '@/lib/admin/totp';
import { OWNER_2FA_ID, OWNER_2FA_TYPE } from '@/lib/admin/twoFactor';

/* ── Fixtures ───────────────────────────────────────────────────────────── */

const USER_ID = 'admin.user.0f8fad5b-d9cb-469f-a165-70867728950e';
const SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const OWNER_PW = 'owner-password-1234567890';
const CODE_FAILURE = 'Kod hatalı ya da kullanılmış. Tekrar deneyin.';
const db = new Map<string, Record<string, unknown>>();

function form(fields: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
}

/** Runs an action that ends in redirect(); returns the target or the returned state. */
async function run<T>(p: Promise<T>): Promise<{ redirect: string } | { state: T }> {
  try {
    return { state: await p };
  } catch (err) {
    const m = /^NEXT_REDIRECT:(.*)$/.exec((err as Error).message);
    if (!m) throw err;
    return { redirect: m[1] };
  }
}

function wireFetch() {
  sanity.client.fetch.mockImplementation(async (query: string, params?: Record<string, string>) => {
    if (params?.email) {
      const doc = [...db.values()].find((d) => d._type === 'adminUser' && d.email === params.email);
      return doc ? { ...doc, totp: doc.totpEnabled === true && typeof doc.totpSecret === 'string' } : null;
    }
    if (params?.id) {
      const doc = db.get(params.id);
      if (!doc) return null;
      if (query.includes(`_type=="${OWNER_2FA_TYPE}"`) && doc._type !== OWNER_2FA_TYPE) return null;
      return { ...doc };
    }
    return null;
  });
}

/** client.patch(): applies set/unset/setIfMissing/inc to the in-memory db and returns the document. */
function wirePatch() {
  const base = sanity.client.patch;
  sanity.client.patch = ((id: string) => {
    const p = base(id);
    p.commit = vi.fn(async () => {
      const doc: Record<string, unknown> = { ...(db.get(id) ?? {}) };
      for (const [op, v] of p.ops) {
        if (op === 'ifRevisionId' && doc._rev !== v) throw Object.assign(new Error('conflict'), { statusCode: 409 });
        if (op === 'set') Object.assign(doc, v);
        if (op === 'unset') for (const k of v as string[]) delete doc[k];
        if (op === 'setIfMissing') for (const [k, val] of Object.entries(v as object)) if (doc[k] === undefined) doc[k] = val;
        if (op === 'inc') for (const [k, n] of Object.entries(v as Record<string, number>)) doc[k] = ((doc[k] as number) ?? 0) + n;
      }
      doc._rev = `${doc._rev}+`;
      db.set(id, doc);
      return { ...doc };
    });
    return p;
  }) as typeof base;
}

function txPatchOps(i = 0): PatchRecorder['ops'] {
  const op = sanity.transactions[i]?.ops.find((o) => o[0] === 'patch');
  return (op?.[2] as PatchRecorder['ops']) ?? [];
}

function seedUser(extra: Record<string, unknown> = {}) {
  db.set(USER_ID, {
    _id: USER_ID,
    _rev: 'r1',
    _type: 'adminUser',
    name: 'Ceren',
    email: 'ceren@example.com',
    role: 'editor',
    passwordHash: 'scrypt$x',
    tokenVersion: 2,
    ...extra,
  });
}

beforeEach(() => {
  sanity = makeClient();
  vi.clearAllMocks();
  cookieJar.clear();
  db.clear();
  wireFetch();
  wirePatch();
  vi.stubEnv('ADMIN_PASSWORD', OWNER_PW);
  vi.stubEnv('ADMIN_SESSION_SECRET', 'x'.repeat(48));
});
afterEach(() => {
  vi.unstubAllEnvs();
});

/* ── Password step ──────────────────────────────────────────────────────── */

describe('password step', () => {
  it('without 2FA: session cookie, IP reservation released', async () => {
    seedUser();
    verifyPassword.mockResolvedValue(true);
    const res = await run(loginAction({}, form({ email: 'ceren@example.com', password: 'pw-1234567890', next: '/admin/media' })));
    expect(res).toEqual({ redirect: '/admin/media' });
    expect(await verifySessionToken(cookieJar.get(ADMIN_COOKIE))).toMatchObject({ sub: USER_ID, tv: 2 });
    expect(releaseAttempt).toHaveBeenCalledTimes(1);
  });

  it('with 2FA: only the pending cookie, back to /admin/login, own IP slot and account attempt given back', async () => {
    seedUser({ totpEnabled: true, totpSecret: SECRET });
    verifyPassword.mockResolvedValue(true);
    const res = await run(loginAction({}, form({ email: 'ceren@example.com', password: 'pw-1234567890', next: '/admin/media' })));
    expect(res).toEqual({ redirect: '/admin/login' });
    expect(cookieJar.has(ADMIN_COOKIE)).toBe(false);
    expect(cookieJar.has(PENDING_2FA_COOKIE)).toBe(true);
    expect(await verifySessionToken(cookieJar.get(PENDING_2FA_COOKIE))).toBeNull();
    // The password was right: its IP reservation goes back (no IP failure left per 2FA login).
    expect(releaseAttempt).toHaveBeenCalledTimes(1);
    // The right password gives its account attempt back; earlier failures would stay.
    expect(db.get(USER_ID)!.failedLogins).toBe(0);
  });

  it('a wrong password with 2FA on never reaches the code step', async () => {
    seedUser({ totpEnabled: true, totpSecret: SECRET });
    verifyPassword.mockResolvedValue(false);
    const res = await run(loginAction({}, form({ email: 'ceren@example.com', password: 'wrong' })));
    expect(res).toEqual({ state: { error: 'E-posta veya şifre hatalı.' } });
    expect(cookieJar.size).toBe(0);
  });

  it('owner without admin.owner2fa: unchanged password-only login', async () => {
    const res = await run(loginAction({}, form({ email: '', password: OWNER_PW })));
    expect(res).toEqual({ redirect: '/admin' });
    expect(await verifySessionToken(cookieJar.get(ADMIN_COOKIE))).toMatchObject({ sub: 'owner', role: 'owner' });
  });

  it('owner with admin.owner2fa: pending cookie; ADMIN_OWNER_2FA_DISABLE=1 skips it', async () => {
    db.set(OWNER_2FA_ID, { _id: OWNER_2FA_ID, _rev: 'o1', _type: OWNER_2FA_TYPE, totpEnabled: true, totpSecret: SECRET });
    expect(await run(loginAction({}, form({ email: '', password: OWNER_PW })))).toEqual({ redirect: '/admin/login' });
    expect(cookieJar.has(ADMIN_COOKIE)).toBe(false);
    expect(releaseAttempt).toHaveBeenCalledTimes(1);

    cookieJar.clear();
    vi.stubEnv('ADMIN_OWNER_2FA_DISABLE', '1');
    expect(await run(loginAction({}, form({ email: '', password: OWNER_PW })))).toEqual({ redirect: '/admin' });
    expect(cookieJar.has(ADMIN_COOKIE)).toBe(true);
  });

  it('owner login refuses (does not skip the factor) when the 2FA document cannot be read', async () => {
    sanity.client.fetch.mockRejectedValueOnce(new Error('down'));
    const res = await run(loginAction({}, form({ email: '', password: OWNER_PW })));
    expect(res).toMatchObject({ state: { error: expect.stringContaining('yapılamıyor') } });
    expect(cookieJar.has(ADMIN_COOKIE)).toBe(false);
  });
});

/* ── Code step ──────────────────────────────────────────────────────────── */

async function passwordStep() {
  verifyPassword.mockResolvedValue(true);
  await run(loginAction({}, form({ email: 'ceren@example.com', password: 'pw-1234567890', next: '/admin/schedule' })));
  vi.clearAllMocks();
}

describe('code step', () => {
  it('a valid TOTP code starts the session and stores the step with ifRevisionId', async () => {
    seedUser({ totpEnabled: true, totpSecret: SECRET, totpLastStep: 0 });
    await passwordStep();
    const res = await run(verifyTwoFactorAction({}, form({ code: totpCode(SECRET)! })));
    expect(res).toEqual({ redirect: '/admin/schedule' });
    expect(await verifySessionToken(cookieJar.get(ADMIN_COOKIE))).toMatchObject({ sub: USER_ID, tv: 2 });
    expect(cookieJar.has(PENDING_2FA_COOKIE)).toBe(false);
    const ops = txPatchOps();
    expect(ops[0][0]).toBe('ifRevisionId');
    expect(ops.find((o) => o[0] === 'set')?.[1]).toMatchObject({ totpLastStep: expect.any(Number) });
    expect(ops.find((o) => o[0] === 'unset')?.[1]).toEqual(['failedLogins', 'lockedUntil']);
    expect(releaseAttempt).toHaveBeenCalledTimes(1);
  });

  it('a wrong or reused code fails generically and counts toward the account lock', async () => {
    seedUser({ totpEnabled: true, totpSecret: SECRET, totpLastStep: totpStep() + 1 });
    await passwordStep();
    expect(await run(verifyTwoFactorAction({}, form({ code: '000000' })))).toEqual({ state: { error: CODE_FAILURE } });
    // Current code, but its step is not newer than the last accepted one.
    expect(await run(verifyTwoFactorAction({}, form({ code: totpCode(SECRET)! })))).toEqual({ state: { error: CODE_FAILURE } });
    expect(cookieJar.has(ADMIN_COOKIE)).toBe(false);
    expect(db.get(USER_ID)!.failedLogins).toBe(2); // the password step gave its attempt back; 2 codes
    expect(sanity.transactions).toHaveLength(0);
  });

  it('4 typos, then the right password and the right code: logged in, not locked', async () => {
    seedUser({ totpEnabled: true, totpSecret: SECRET, totpLastStep: 0, failedLogins: 4 });
    await passwordStep();
    expect(db.get(USER_ID)!.failedLogins).toBe(4);
    expect(await run(verifyTwoFactorAction({}, form({ code: totpCode(SECRET)! })))).toEqual({ redirect: '/admin/schedule' });
    expect(db.get(USER_ID)!.lockedUntil).toBeUndefined();
  });

  it('locks after too many failures with the same message, even for a right code', async () => {
    seedUser({ totpEnabled: true, totpSecret: SECRET, totpLastStep: 0 });
    await passwordStep();
    for (let i = 0; i < 5; i++) await run(verifyTwoFactorAction({}, form({ code: '000000' })));
    expect(typeof db.get(USER_ID)!.lockedUntil).toBe('string');
    expect(await run(verifyTwoFactorAction({}, form({ code: totpCode(SECRET)! })))).toEqual({ state: { error: CODE_FAILURE } });
    expect(cookieJar.has(ADMIN_COOKIE)).toBe(false);
  });

  it('a recovery code works once and is removed', async () => {
    const code = 'abcd-efgh-jkmn';
    seedUser({ totpEnabled: true, totpSecret: SECRET, totpRecovery: [hashRecoveryCode(code, USER_ID), 'keep'] });
    await passwordStep();
    expect(await run(verifyTwoFactorAction({}, form({ code })))).toEqual({ redirect: '/admin/schedule' });
    expect(txPatchOps().find((o) => o[0] === 'set')?.[1]).toMatchObject({ totpRecovery: ['keep'] });
  });

  it('sessions revoked since the password step (tokenVersion) → back to the login', async () => {
    seedUser({ totpEnabled: true, totpSecret: SECRET });
    await passwordStep();
    db.set(USER_ID, { ...db.get(USER_ID)!, tokenVersion: 3 });
    expect(await run(verifyTwoFactorAction({}, form({ code: totpCode(SECRET)! })))).toEqual({ redirect: '/admin/login?dogrulama=sure' });
    expect(cookieJar.has(ADMIN_COOKIE)).toBe(false);
  });

  it('without a pending cookie there is no code step', async () => {
    seedUser({ totpEnabled: true, totpSecret: SECRET });
    expect(await run(verifyTwoFactorAction({}, form({ code: totpCode(SECRET)! })))).toEqual({ redirect: '/admin/login?dogrulama=sure' });
    expect(sanity.client.fetch).not.toHaveBeenCalled();
  });

  it('owner: valid code → owner session; wrong code → generic failure', async () => {
    db.set(OWNER_2FA_ID, { _id: OWNER_2FA_ID, _rev: 'o1', _type: OWNER_2FA_TYPE, totpEnabled: true, totpSecret: SECRET, totpLastStep: 0 });
    await run(loginAction({}, form({ email: '', password: OWNER_PW })));
    expect(await run(verifyTwoFactorAction({}, form({ code: '000000' })))).toEqual({ state: { error: CODE_FAILURE } });
    expect(await run(verifyTwoFactorAction({}, form({ code: totpCode(SECRET)! })))).toEqual({ redirect: '/admin' });
    expect(await verifySessionToken(cookieJar.get(ADMIN_COOKIE))).toMatchObject({ sub: 'owner', role: 'owner' });
    expect(sanity.transactions[0].ops[0][1]).toBe(OWNER_2FA_ID);
    // Both code attempts were counted account-wide; only the accepted one is given back.
    expect(reserveOwnerCodeAttempt).toHaveBeenCalledTimes(2);
    expect(releaseOwnerCodeAttempt).toHaveBeenCalledTimes(1);
  });

  it('owner: the account-wide code cap refuses even a right code, without checking it', async () => {
    db.set(OWNER_2FA_ID, { _id: OWNER_2FA_ID, _rev: 'o1', _type: OWNER_2FA_TYPE, totpEnabled: true, totpSecret: SECRET, totpLastStep: 0 });
    await run(loginAction({}, form({ email: '', password: OWNER_PW })));
    reserveOwnerCodeAttempt.mockResolvedValueOnce({ blockedMinutes: 7, reserved: true });
    const res = await run(verifyTwoFactorAction({}, form({ code: totpCode(SECRET)! })));
    expect(res).toEqual({ state: { error: 'Çok fazla hatalı deneme. 7 dakika sonra tekrar deneyin.' } });
    expect(cookieJar.has(ADMIN_COOKIE)).toBe(false);
    expect(sanity.transactions).toHaveLength(0);
    expect(releaseOwnerCodeAttempt).not.toHaveBeenCalled();
  });

  it('owner: a changed ADMIN_PASSWORD voids the pending step before the owner-wide counter', async () => {
    db.set(OWNER_2FA_ID, { _id: OWNER_2FA_ID, _rev: 'o1', _type: OWNER_2FA_TYPE, totpEnabled: true, totpSecret: SECRET });
    await run(loginAction({}, form({ email: '', password: OWNER_PW })));
    vi.stubEnv('ADMIN_PASSWORD', 'another-owner-password-123');
    await run(verifyTwoFactorAction({}, form({ code: '000000' })));
    expect(reserveOwnerCodeAttempt).not.toHaveBeenCalled();
  });

  it('owner: a changed ADMIN_PASSWORD invalidates the pending step', async () => {
    db.set(OWNER_2FA_ID, { _id: OWNER_2FA_ID, _rev: 'o1', _type: OWNER_2FA_TYPE, totpEnabled: true, totpSecret: SECRET });
    await run(loginAction({}, form({ email: '', password: OWNER_PW })));
    vi.stubEnv('ADMIN_PASSWORD', 'another-owner-password-123');
    expect(await run(verifyTwoFactorAction({}, form({ code: totpCode(SECRET)! })))).toEqual({ redirect: '/admin/login?dogrulama=sure' });
    expect(cookieJar.has(ADMIN_COOKIE)).toBe(false);
  });
});
