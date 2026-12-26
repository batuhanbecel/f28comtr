import { beforeEach, describe, expect, it, vi } from 'vitest';

import { makeClient, type PatchRecorder } from './sanityMock';

/* ── Mocks (no network, no Sanity writes) ──────────────────────────────── */

let sanity = makeClient();
const logActivity = vi.fn();
const revalidatePath = vi.fn();
const requireAdmin = vi.fn();
const verifyPassword = vi.fn();
const cookieSet = vi.fn();
const cookieDelete = vi.fn();
const redirect = vi.fn((to: string) => {
  throw new Error(`NEXT_REDIRECT:${to}`);
});

vi.mock('@/lib/admin/client', () => ({ adminClient: () => sanity.client }));
vi.mock('@/lib/admin/activity', () => ({
  logActivity: (...args: unknown[]) => logActivity(...args),
  SYSTEM_ACTOR: { id: 'system', name: 'Zamanlayıcı' },
}));
vi.mock('next/cache', () => ({ revalidatePath: (...args: unknown[]) => revalidatePath(...args) }));
vi.mock('next/navigation', () => ({ redirect: (to: string) => redirect(to), notFound: vi.fn() }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined, set: cookieSet, delete: cookieDelete }),
  headers: async () => new Headers(),
}));
vi.mock('@/lib/admin/password', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/admin/password')>();
  return {
    ...actual,
    hashPassword: vi.fn(async (pw: string) => `scrypt$test$${pw.length}`),
    verifyPassword: (...args: unknown[]) => verifyPassword(...args),
  };
});
vi.mock('@/lib/admin/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/admin/auth')>();
  return { ...actual, requireAdmin: () => requireAdmin() };
});

import type { AdminUser } from '@/lib/admin/auth';
import { verifySessionToken } from '@/lib/admin/session';
import {
  changeOwnPassword,
  createUser,
  deleteUser,
  listUsers,
  resetPassword,
  setDisabled,
  toUserRow,
  updateUser,
  USER_CONFLICT_MESSAGE,
} from '@/lib/admin/users';
import { sanitizeUserInput, USER_ROW_KEYS } from '@/lib/admin/users.shared';

import { changePasswordAction } from '@/app/admin/(panel)/profile/actions';
import {
  createUserAction,
  deleteUserAction,
  resetUserPasswordAction,
  resetUserTwoFactorAction,
  setUserDisabledAction,
  updateUserAction,
} from '@/app/admin/(panel)/users/actions';

/* ── Fixtures ───────────────────────────────────────────────────────────── */

const FORBIDDEN = 'Bu işlem için yetkiniz yok.';
const SECRET_KEYS = ['passwordHash', 'tokenVersion', 'failedLogins', 'mustChangePassword', 'totpSecret', 'totpRecovery', 'totpLastStep'];

const ids = {
  admin: 'admin.user.aaaaaaaa-0000-4000-8000-000000000001',
  admin2: 'admin.user.aaaaaaaa-0000-4000-8000-000000000002',
  editor: 'admin.user.eeeeeeee-0000-4000-8000-000000000001',
  author: 'admin.user.cccccccc-0000-4000-8000-000000000001',
};

function actor(role: AdminUser['role'], id?: string): AdminUser {
  const resolved = id ?? (role === 'owner' ? 'owner' : ids[role as Exclude<typeof role, 'owner' | 'sender'>]);
  return { id: resolved, name: `${role}-kişi`, email: null, role, isOwner: role === 'owner', mustChangePassword: false };
}

interface StoredUser {
  _id: string;
  _rev: string;
  _type: 'adminUser';
  name: string;
  email: string;
  role: string;
  passwordHash: string;
  tokenVersion: number;
  failedLogins?: number;
  disabled?: boolean;
  lockedUntil?: string;
  createdAt: string;
}

const db = new Map<string, StoredUser>();

function seed() {
  db.clear();
  const base = { _type: 'adminUser' as const, passwordHash: 'scrypt$secret', tokenVersion: 3, failedLogins: 2, createdAt: '2026-01-01T00:00:00Z' };
  db.set(ids.admin, { ...base, _id: ids.admin, _rev: 'r-admin', name: 'Ada', email: 'ada@example.com', role: 'admin' });
  db.set(ids.admin2, { ...base, _id: ids.admin2, _rev: 'r-admin2', name: 'Berk', email: 'berk@example.com', role: 'admin' });
  db.set(ids.editor, { ...base, _id: ids.editor, _rev: 'r-editor', name: 'Ceren', email: 'ceren@example.com', role: 'editor' });
  db.set(ids.author, { ...base, _id: ids.author, _rev: 'r-author', name: 'Deniz', email: 'deniz@example.com', role: 'author' });
}

/** Routes the mocked GROQ fetches to the in-memory db. */
function wireFetch() {
  sanity.client.fetch.mockImplementation(async (query: string, params?: Record<string, string>) => {
    if (query.startsWith('count(')) {
      return [...db.values()].filter((u) => u.email === params?.email && u._id !== params?.exceptId).length;
    }
    if (query.includes('order(name asc)')) return [...db.values()];
    if (params?.id) return db.get(params.id) ?? null;
    return null;
  });
}

function mutationCount(): number {
  const txOps = sanity.transactions.reduce((n, t) => n + t.ops.length, 0);
  return txOps + sanity.patches.length;
}

/** The patch ops recorded for `id` in the first transaction. */
function patchOps(id: string): PatchRecorder['ops'] {
  const op = sanity.transactions[0]?.ops.find((o) => o[0] === 'patch' && o[1] === id);
  return (op?.[2] as PatchRecorder['ops']) ?? [];
}

function setOp(id: string): Record<string, unknown> {
  return (patchOps(id).find((o) => o[0] === 'set')?.[1] as Record<string, unknown>) ?? {};
}

beforeEach(() => {
  sanity = makeClient();
  vi.clearAllMocks();
  seed();
  wireFetch();
  process.env.ADMIN_PASSWORD = 'owner-password-1234567890';
  process.env.ADMIN_SESSION_SECRET = 'x'.repeat(48);
});

/* ── sanitizeUserInput ──────────────────────────────────────────────────── */

describe('sanitizeUserInput', () => {
  it('trims, collapses whitespace and lowercases the e-mail', () => {
    expect(sanitizeUserInput({ name: '  Ada   Lovelace ', email: ' ADA@Example.COM ', role: 'editor' })).toEqual({
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      role: 'editor',
    });
  });

  it('rejects missing or long names', () => {
    expect(sanitizeUserInput({ name: '   ', email: 'a@b.co', role: 'author' })).toBe('Ad gerekli.');
    expect(sanitizeUserInput({ name: 'x'.repeat(81), email: 'a@b.co', role: 'author' })).toMatch(/80/);
  });

  it('rejects invalid or long e-mails', () => {
    expect(sanitizeUserInput({ name: 'A', email: 'not-an-email', role: 'author' })).toBe('Geçerli bir e-posta adresi girin.');
    expect(sanitizeUserInput({ name: 'A', email: 'a b@c.de', role: 'author' })).toBe('Geçerli bir e-posta adresi girin.');
    expect(sanitizeUserInput({ name: 'A', email: `${'a'.repeat(250)}@b.co`, role: 'author' })).toMatch(/254/);
    expect(sanitizeUserInput({ name: 'A', email: 'a\u0001@b.co', role: 'author' })).toBe('Geçerli bir e-posta adresi girin.');
  });

  it('rejects the owner role and unknown roles', () => {
    expect(sanitizeUserInput({ name: 'A', email: 'a@b.co', role: 'owner' })).toBe('Geçersiz rol.');
    expect(sanitizeUserInput({ name: 'A', email: 'a@b.co', role: 'root' })).toBe('Geçersiz rol.');
    expect(sanitizeUserInput(null)).toBe('Geçersiz form.');
  });
});

/* ── UserRow never carries secrets ──────────────────────────────────────── */

describe('UserRow', () => {
  it('toUserRow copies only whitelisted keys', () => {
    const row = toUserRow({ ...db.get(ids.editor)!, lockedUntil: '2999-01-01T00:00:00Z', lastLoginAt: '2026-12-01T10:00:00Z' });
    expect(row).not.toBeNull();
    for (const key of Object.keys(row!)) expect(USER_ROW_KEYS as readonly string[]).toContain(key);
    for (const key of SECRET_KEYS) expect(row).not.toHaveProperty(key);
    expect(row!.locked).toBe(true);
  });

  it('listUsers strips secrets even when the query returns them', async () => {
    const rows = await listUsers();
    expect(rows).toHaveLength(4);
    for (const row of rows) for (const key of SECRET_KEYS) expect(row).not.toHaveProperty(key);
    expect(JSON.stringify(rows)).not.toContain('scrypt$');
  });
});

/* ── createUser ─────────────────────────────────────────────────────────── */

describe('createUser', () => {
  it('stores a hashed temp password and returns only id + tempPassword', async () => {
    const res = await createUser({ name: 'Ece', email: 'ECE@example.com', role: 'author' }, actor('admin'));
    expect(Object.keys(res).sort()).toEqual(['id', 'tempPassword']);
    expect(res.id).toMatch(/^admin\.user\.[0-9a-f-]{36}$/);
    expect(res.tempPassword).toHaveLength(16);
    expect(JSON.stringify(res)).not.toContain('scrypt$');

    const created = sanity.transactions[0].ops[0][1] as Record<string, unknown>;
    expect(created).toMatchObject({
      _id: res.id,
      _type: 'adminUser',
      email: 'ece@example.com',
      role: 'author',
      tokenVersion: 0,
      mustChangePassword: true,
    });
    expect(created.passwordHash).toBe('scrypt$test$16');
    expect(logActivity).toHaveBeenCalledWith(expect.objectContaining({ id: ids.admin }), expect.objectContaining({ action: 'user_create' }));
  });

  it('only the owner creates admin-role users', async () => {
    await expect(createUser({ name: 'X', email: 'x@example.com', role: 'admin' }, actor('admin'))).rejects.toThrow(FORBIDDEN);
    expect(mutationCount()).toBe(0);
    await expect(createUser({ name: 'X', email: 'x@example.com', role: 'admin' }, actor('owner'))).resolves.toHaveProperty('id');
  });

  it('editors and authors cannot create users', async () => {
    await expect(createUser({ name: 'X', email: 'x@example.com', role: 'author' }, actor('editor'))).rejects.toThrow(FORBIDDEN);
    await expect(createUser({ name: 'X', email: 'x@example.com', role: 'author' }, actor('author'))).rejects.toThrow(FORBIDDEN);
    expect(mutationCount()).toBe(0);
  });

  it('rejects a taken e-mail', async () => {
    await expect(createUser({ name: 'X', email: 'Ceren@example.com', role: 'author' }, actor('admin'))).rejects.toThrow(/başka bir kullanıcıda/);
    expect(mutationCount()).toBe(0);
  });
});

/* ── Management rules ───────────────────────────────────────────────────── */

describe('management rules', () => {
  it('an admin cannot edit, disable, reset or delete another admin', async () => {
    const a = actor('admin');
    await expect(updateUser(ids.admin2, { name: 'Yeni', email: 'berk@example.com', role: 'admin' }, a)).rejects.toThrow(FORBIDDEN);
    await expect(setDisabled(ids.admin2, true, a)).rejects.toThrow(FORBIDDEN);
    await expect(resetPassword(ids.admin2, a)).rejects.toThrow(FORBIDDEN);
    await expect(deleteUser(ids.admin2, a)).rejects.toThrow(FORBIDDEN);
    expect(mutationCount()).toBe(0);
  });

  it('an admin cannot promote an editor to admin', async () => {
    await expect(updateUser(ids.editor, { name: 'Ceren', email: 'ceren@example.com', role: 'admin' }, actor('admin'))).rejects.toThrow(FORBIDDEN);
    expect(mutationCount()).toBe(0);
  });

  it('nobody changes their own role, disables or deletes themselves', async () => {
    const a = actor('admin');
    await expect(updateUser(ids.admin, { name: 'Ada', email: 'ada@example.com', role: 'editor' }, a)).rejects.toThrow(FORBIDDEN);
    await expect(setDisabled(ids.admin, true, a)).rejects.toThrow(FORBIDDEN);
    await expect(deleteUser(ids.admin, a)).rejects.toThrow(FORBIDDEN);
    expect(mutationCount()).toBe(0);
  });

  it('the owner cannot be managed (not a document id)', async () => {
    await expect(setDisabled('owner', true, actor('owner'))).rejects.toThrow('Geçersiz belge kimliği');
    await expect(deleteUser('owner', actor('admin'))).rejects.toThrow('Geçersiz belge kimliği');
    expect(mutationCount()).toBe(0);
  });

  it('an admin edits an editor with ifRevisionId and logs the changed fields', async () => {
    const row = await updateUser(ids.editor, { name: 'Ceren Y', email: 'ceren@example.com', role: 'author' }, actor('admin'));
    expect(row).toMatchObject({ id: ids.editor, name: 'Ceren Y', role: 'author' });
    for (const key of SECRET_KEYS) expect(row).not.toHaveProperty(key);
    expect(patchOps(ids.editor)[0]).toEqual(['ifRevisionId', 'r-editor']);
    expect(setOp(ids.editor)).toEqual({ name: 'Ceren Y', role: 'author' });
    const entry = logActivity.mock.calls[0][1] as { action: string; detail: string };
    expect(entry.action).toBe('user_update');
    expect(entry.detail).toContain('ad, rol');
    expect(entry.detail).not.toContain('@');
  });

  it('the owner may delete an admin; disabling bumps tokenVersion', async () => {
    await deleteUser(ids.admin2, actor('owner'));
    expect(sanity.transactions[0].ops.map((o) => o[0])).toEqual(['patch', 'delete']);
    expect(patchOps(ids.admin2)[0]).toEqual(['ifRevisionId', 'r-admin2']);

    sanity = makeClient();
    wireFetch();
    await setDisabled(ids.editor, true, actor('admin'));
    expect(setOp(ids.editor)).toEqual({ disabled: true, tokenVersion: 4 });
  });

  it('reset returns only the temp password and forces a change', async () => {
    const temp = await resetPassword(ids.author, actor('admin'));
    expect(typeof temp).toBe('string');
    expect(temp).toHaveLength(16);
    expect(setOp(ids.author)).toMatchObject({ mustChangePassword: true, tokenVersion: 4 });
  });

  it('maps a 409 to the Turkish conflict copy', async () => {
    sanity.state.commitError = Object.assign(new Error('conflict'), { statusCode: 409 });
    await expect(setDisabled(ids.editor, true, actor('admin'))).rejects.toThrow(USER_CONFLICT_MESSAGE);
  });
});

/* ── Server actions ─────────────────────────────────────────────────────── */

describe('user actions', () => {
  it.each(['editor', 'author'] as const)('%s gets the forbidden copy and nothing is written', async (role) => {
    requireAdmin.mockResolvedValue(actor(role));
    const results = await Promise.all([
      createUserAction({ name: 'X', email: 'x@example.com', role: 'author' }),
      updateUserAction(ids.author, { name: 'X', email: 'deniz@example.com', role: 'author' }),
      setUserDisabledAction(ids.author, true),
      resetUserPasswordAction(ids.author),
      deleteUserAction(ids.author),
    ]);
    for (const r of results) expect(r).toEqual({ ok: false, error: FORBIDDEN });
    expect(mutationCount()).toBe(0);
    expect(sanity.client.fetch).not.toHaveBeenCalled();
  });

  it('an admin deleting another admin is refused without a mutation', async () => {
    requireAdmin.mockResolvedValue(actor('admin'));
    expect(await deleteUserAction(ids.admin2)).toEqual({ ok: false, error: FORBIDDEN });
    expect(await setUserDisabledAction(ids.admin, true)).toEqual({ ok: false, error: FORBIDDEN });
    expect(mutationCount()).toBe(0);
  });

  it('createUserAction result has no secret fields', async () => {
    requireAdmin.mockResolvedValue(actor('admin'));
    const res = await createUserAction({ name: 'Ece', email: 'ece@example.com', role: 'editor' });
    expect(res.ok).toBe(true);
    expect(Object.keys(res).sort()).toEqual(['id', 'ok', 'tempPassword']);
  });

  it('updateUserAction returns a UserRow only', async () => {
    requireAdmin.mockResolvedValue(actor('admin'));
    const res = await updateUserAction(ids.editor, { name: 'Ceren', email: 'ceren2@example.com', role: 'editor' });
    expect(res.ok).toBe(true);
    if (res.ok) for (const key of Object.keys(res.user)) expect(USER_ROW_KEYS as readonly string[]).toContain(key);
  });
});

/* ── Own password change ────────────────────────────────────────────────── */

describe('password change', () => {
  it('a wrong current password is refused without a write', async () => {
    verifyPassword.mockResolvedValue(false);
    const res = await changeOwnPassword(actor('editor'), 'wrong-password', 'new-password-123', 'new-password-123');
    expect(res).toEqual({ ok: false, error: 'Mevcut şifre hatalı.' });
    expect(mutationCount()).toBe(0);
  });

  it('checks the new password', async () => {
    verifyPassword.mockResolvedValue(true);
    expect(await changeOwnPassword(actor('editor'), 'old-password-123', 'short', 'short')).toEqual({
      ok: false,
      error: 'Şifre en az 12 karakter olmalı.',
    });
    expect(await changeOwnPassword(actor('editor'), 'old-password-123', 'new-password-123', 'other-password-1')).toMatchObject({ ok: false });
    expect(await changeOwnPassword(actor('editor'), 'old-password-123', 'ceren@example.com', 'ceren@example.com')).toMatchObject({ ok: false });
    expect(mutationCount()).toBe(0);
  });

  it('stores the hash, clears mustChangePassword and bumps tokenVersion', async () => {
    verifyPassword.mockResolvedValue(true);
    const res = await changeOwnPassword(actor('editor'), 'old-password-123', 'new-password-123', 'new-password-123');
    expect(res).toEqual({ ok: true, sub: ids.editor, role: 'editor', tokenVersion: 4 });
    expect(verifyPassword).toHaveBeenCalledWith('old-password-123', 'scrypt$secret');
    expect(patchOps(ids.editor)[0]).toEqual(['ifRevisionId', 'r-editor']);
    expect(setOp(ids.editor)).toMatchObject({ passwordHash: 'scrypt$test$16', mustChangePassword: false, tokenVersion: 4 });
    expect(logActivity).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'password_change' }));
  });

  it('the owner cannot change the env password here', async () => {
    expect(await changeOwnPassword(actor('owner'), 'a', 'b', 'b')).toMatchObject({ ok: false });
    expect(sanity.client.fetch).not.toHaveBeenCalled();
  });

  it('changePasswordAction re-issues the cookie with the new tokenVersion', async () => {
    verifyPassword.mockResolvedValue(true);
    requireAdmin.mockResolvedValue(actor('editor'));
    const res = await changePasswordAction({ current: 'old-password-123', next: 'new-password-123', confirm: 'new-password-123' });
    expect(res).toEqual({ ok: true });
    expect(cookieSet).toHaveBeenCalledTimes(1);
    const [name, token, opts] = cookieSet.mock.calls[0] as [string, string, Record<string, unknown>];
    expect(name).toBe('f28_admin');
    expect(opts).toMatchObject({ httpOnly: true, sameSite: 'strict', path: '/' });
    const payload = await verifySessionToken(token);
    expect(payload).toMatchObject({ sub: ids.editor, role: 'editor', tv: 4 });
    expect(JSON.stringify(res)).not.toContain('scrypt');
  });

  it('changePasswordAction keeps the cookie on a wrong current password', async () => {
    verifyPassword.mockResolvedValue(false);
    requireAdmin.mockResolvedValue(actor('editor'));
    const res = await changePasswordAction({ current: 'x', next: 'new-password-123', confirm: 'new-password-123' });
    expect(res).toEqual({ ok: false, error: 'Mevcut şifre hatalı.' });
    expect(cookieSet).not.toHaveBeenCalled();
  });
});

/* ── Two-factor flag and admin reset ────────────────────────────────────── */

describe('two-factor (users module)', () => {
  const TOTP = { totpEnabled: true, totpSecret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP', totpLastStep: 5, totpRecovery: ['hash-a', 'hash-b'] };

  function enable2fa(id: string) {
    db.set(id, { ...db.get(id)!, ...TOTP, twoFactor: true } as StoredUser);
  }

  it('toUserRow exposes only the twoFactor flag, never the secret or codes', () => {
    enable2fa(ids.editor);
    const row = toUserRow(db.get(ids.editor)!);
    expect(row!.twoFactor).toBe(true);
    for (const key of Object.keys(row!)) expect(USER_ROW_KEYS as readonly string[]).toContain(key);
    expect(JSON.stringify(row)).not.toContain(TOTP.totpSecret);
    expect(toUserRow(db.get(ids.author)!)!.twoFactor).toBe(false);
  });

  it('an admin resets an editor: secret, codes and step removed, sessions revoked, logged', async () => {
    enable2fa(ids.editor);
    requireAdmin.mockResolvedValue(actor('admin'));
    expect(await resetUserTwoFactorAction(ids.editor)).toEqual({ ok: true });
    expect(patchOps(ids.editor)[0]).toEqual(['ifRevisionId', 'r-editor']);
    expect(setOp(ids.editor)).toEqual({ tokenVersion: 4 });
    const unset = patchOps(ids.editor).find((o) => o[0] === 'unset')?.[1] as string[];
    expect(unset).toEqual(expect.arrayContaining(['totpEnabled', 'totpSecret', 'totpRecovery', 'totpLastStep', 'totpPendingSecret', 'failedLogins', 'lockedUntil']));
    expect(logActivity).toHaveBeenCalledWith(
      expect.objectContaining({ id: ids.admin }),
      expect.objectContaining({ action: 'two_factor_reset', targetId: ids.editor, detail: expect.stringContaining('İki adımlı') }),
    );
  });

  it('an admin cannot reset another admin; the owner can', async () => {
    enable2fa(ids.admin2);
    requireAdmin.mockResolvedValue(actor('admin'));
    expect(await resetUserTwoFactorAction(ids.admin2)).toEqual({ ok: false, error: FORBIDDEN });
    expect(mutationCount()).toBe(0);
    requireAdmin.mockResolvedValue(actor('owner'));
    expect(await resetUserTwoFactorAction(ids.admin2)).toEqual({ ok: true });
  });

  it('nobody resets their own 2FA here, and editors cannot reset anyone', async () => {
    enable2fa(ids.admin);
    enable2fa(ids.author);
    requireAdmin.mockResolvedValue(actor('admin'));
    expect(await resetUserTwoFactorAction(ids.admin)).toMatchObject({ ok: false, error: expect.stringContaining('Profil') });
    requireAdmin.mockResolvedValue(actor('editor'));
    expect(await resetUserTwoFactorAction(ids.author)).toEqual({ ok: false, error: FORBIDDEN });
    expect(mutationCount()).toBe(0);
  });

  it('refuses a user without 2FA and invalid ids', async () => {
    requireAdmin.mockResolvedValue(actor('admin'));
    expect(await resetUserTwoFactorAction(ids.author)).toMatchObject({ ok: false });
    expect(await resetUserTwoFactorAction('drafts.x')).toMatchObject({ ok: false });
    expect(mutationCount()).toBe(0);
  });
});
