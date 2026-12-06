import { beforeEach, describe, expect, it, vi } from 'vitest';

import { can, type AdminRole, type Capability } from '@/lib/admin/permissions';

import { makeClient } from './sanityMock';

let sanity = makeClient();
let role: AdminRole = 'author';
const user = () => ({
  id: 'admin.user.11111111-2222-4333-8444-555555555555',
  name: 'Ayşe',
  email: null,
  role,
  isOwner: false,
  mustChangePassword: false,
});

vi.mock('@/lib/admin/client', () => ({ adminClient: () => sanity.client }));
vi.mock('@/lib/admin/activity', () => ({ logActivity: vi.fn(), SYSTEM_ACTOR: { id: 'system', name: 'Sistem' } }));
vi.mock('next/server', () => ({ after: (fn: () => unknown) => void fn() }));
vi.mock('@/lib/admin/auth', () => ({
  requireAdmin: vi.fn(async () => user()),
  assertCan: (u: { role: AdminRole }, cap: Capability) => {
    if (!can(u.role, cap)) throw new Error('Bu işlem için yetkiniz yok.');
  },
}));

import { editorPresence } from '@/app/admin/_lib/editorActions';
import { heartbeatLock, purgeStaleLocks, releaseLock, releaseLocksOf } from '@/lib/admin/locks';
import {
  isLockStale,
  LOCK_HEARTBEAT_MS,
  LOCK_STALE_MS,
  lockBannerText,
  lockDocId,
  otherActiveHolder,
} from '@/lib/admin/locks.shared';

const NOW = Date.parse('2026-12-05T12:00:00.000Z');
const ago = (ms: number) => new Date(NOW - ms).toISOString();
const me = { id: 'admin.user.me', name: 'Ayşe' };
const other = { userId: 'admin.user.other', name: 'Mehmet' };

beforeEach(() => {
  sanity = makeClient();
  role = 'author';
  vi.clearAllMocks();
});

describe('lock helpers', () => {
  it('uses the private admin.lock namespace', () => {
    expect(lockDocId('aiWork-1')).toBe('admin.lock.aiWork-1');
  });

  it('heartbeat interval is shorter than the stale window', () => {
    expect(LOCK_HEARTBEAT_MS).toBe(90_000);
    expect(LOCK_STALE_MS).toBe(180_000);
    expect(LOCK_HEARTBEAT_MS * 2).toBeLessThanOrEqual(LOCK_STALE_MS);
  });

  it('treats missing, malformed and old locks as stale', () => {
    expect(isLockStale(null, NOW)).toBe(true);
    expect(isLockStale({ userId: 'x', heartbeatAt: 'nope' }, NOW)).toBe(true);
    expect(isLockStale({ heartbeatAt: ago(0) }, NOW)).toBe(true);
    expect(isLockStale({ userId: 'x', heartbeatAt: ago(LOCK_STALE_MS) }, NOW)).toBe(true);
    expect(isLockStale({ userId: 'x', heartbeatAt: ago(LOCK_STALE_MS - 1) }, NOW)).toBe(false);
  });

  it('reports only another user with a fresh heartbeat', () => {
    expect(otherActiveHolder({ ...other, heartbeatAt: ago(1000) }, me.id, NOW)).toEqual({
      ...other,
      heartbeatAt: ago(1000),
    });
    expect(otherActiveHolder({ userId: me.id, name: 'Ayşe', heartbeatAt: ago(1000) }, me.id, NOW)).toBeNull();
    expect(otherActiveHolder({ ...other, heartbeatAt: ago(LOCK_STALE_MS + 1) }, me.id, NOW)).toBeNull();
    expect(otherActiveHolder({ userId: 'u', name: '  ', heartbeatAt: ago(1) }, me.id, NOW)?.name).toBe('Başka bir kullanıcı');
  });

  it('builds the banner text', () => {
    expect(lockBannerText({ name: 'Mehmet' })).toBe('Mehmet bu içeriği düzenliyor');
  });
});

describe('heartbeatLock', () => {
  const now = new Date(NOW);

  it('creates a free lock', async () => {
    sanity.client.fetch.mockResolvedValueOnce(null);
    const res = await heartbeatLock('aiWork-1', me, { now });
    expect(res).toEqual({ held: true, holder: null });
    expect(sanity.transactions).toHaveLength(1);
    expect(sanity.transactions[0].ops[0]).toEqual([
      'create',
      { _id: 'admin.lock.aiWork-1', _type: 'adminLock', docId: 'aiWork-1', userId: me.id, name: 'Ayşe', heartbeatAt: now.toISOString() },
    ]);
  });

  it('refreshes its own lock guarded by the revision', async () => {
    sanity.client.fetch.mockResolvedValueOnce({ _id: 'admin.lock.aiWork-1', _rev: 'r1', userId: me.id, name: 'Ayşe', heartbeatAt: ago(60_000) });
    const res = await heartbeatLock('aiWork-1', me, { now });
    expect(res.held).toBe(true);
    const [op, id, patchOps] = sanity.transactions[0].ops[0] as [string, string, unknown[]];
    expect(op).toBe('patch');
    expect(id).toBe('admin.lock.aiWork-1');
    expect(patchOps[0]).toEqual(['ifRevisionId', 'r1']);
  });

  it('does not write while someone else holds an active lock', async () => {
    sanity.client.fetch.mockResolvedValueOnce({ _id: 'admin.lock.aiWork-1', _rev: 'r1', ...other, heartbeatAt: ago(30_000) });
    const res = await heartbeatLock('aiWork-1', me, { now });
    expect(res.held).toBe(false);
    expect(res.holder?.name).toBe('Mehmet');
    expect(sanity.transactions).toHaveLength(0);
  });

  it('takes over an active lock with "Devral"', async () => {
    sanity.client.fetch.mockResolvedValueOnce({ _id: 'admin.lock.aiWork-1', _rev: 'r1', ...other, heartbeatAt: ago(30_000) });
    const res = await heartbeatLock('aiWork-1', me, { now, takeover: true });
    expect(res).toEqual({ held: true, holder: null });
    expect(sanity.transactions).toHaveLength(1);
  });

  it('takes a stale lock without takeover', async () => {
    sanity.client.fetch.mockResolvedValueOnce({ _id: 'admin.lock.aiWork-1', _rev: 'r1', ...other, heartbeatAt: ago(LOCK_STALE_MS + 5) });
    const res = await heartbeatLock('aiWork-1', me, { now });
    expect(res.held).toBe(true);
  });

  it('reports the winner after a write race', async () => {
    sanity.client.fetch
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ _id: 'admin.lock.aiWork-1', _rev: 'r2', ...other, heartbeatAt: now.toISOString() });
    sanity.state.commitError = Object.assign(new Error('conflict'), { statusCode: 409 });
    const res = await heartbeatLock('aiWork-1', me, { now });
    expect(res).toEqual({ held: false, holder: { ...other, heartbeatAt: now.toISOString() } });
  });

  it('rethrows other errors', async () => {
    sanity.client.fetch.mockResolvedValueOnce(null);
    sanity.state.commitError = Object.assign(new Error('boom'), { statusCode: 500 });
    await expect(heartbeatLock('aiWork-1', me, { now })).rejects.toThrow('boom');
  });

  it('rejects private, draft and malformed ids', async () => {
    await expect(heartbeatLock('admin.user.x', me)).rejects.toThrow();
    await expect(heartbeatLock('drafts.aiWork-1', me)).rejects.toThrow();
    await expect(heartbeatLock('../x', me)).rejects.toThrow();
    expect(sanity.client.fetch).not.toHaveBeenCalled();
  });
});

describe('releaseLock', () => {
  it('removes only its own lock', async () => {
    sanity.client.fetch.mockResolvedValueOnce({ _id: 'admin.lock.aiWork-1', _rev: 'r1', userId: me.id, heartbeatAt: ago(1) });
    expect(await releaseLock('aiWork-1', me)).toBe(true);
    expect(sanity.transactions[0].ops).toEqual([
      ['patch', 'admin.lock.aiWork-1', [['ifRevisionId', 'r1']]],
      ['delete', 'admin.lock.aiWork-1'],
    ]);
  });

  it("leaves someone else's lock alone", async () => {
    sanity.client.fetch.mockResolvedValueOnce({ _id: 'admin.lock.aiWork-1', _rev: 'r1', ...other, heartbeatAt: ago(1) });
    expect(await releaseLock('aiWork-1', me)).toBe(false);
    expect(sanity.transactions).toHaveLength(0);
  });

  it('returns false when the lock changed meanwhile', async () => {
    sanity.client.fetch.mockResolvedValueOnce({ _id: 'admin.lock.aiWork-1', _rev: 'r1', userId: me.id, heartbeatAt: ago(1) });
    sanity.state.commitError = Object.assign(new Error('conflict'), { statusCode: 409 });
    expect(await releaseLock('aiWork-1', me)).toBe(false);
  });
});

describe('housekeeping', () => {
  it('purges stale locks by cutoff', async () => {
    sanity.client.fetch.mockResolvedValueOnce(['admin.lock.a', 'admin.lock.b']);
    expect(await purgeStaleLocks(new Date(NOW))).toBe(2);
    const [query, params] = sanity.client.fetch.mock.calls[0] as [string, { cutoff: string }];
    expect(query).toContain('admin.lock.**');
    expect(params.cutoff).toBe(ago(LOCK_STALE_MS));
    expect(sanity.transactions[0].ops).toEqual([
      ['delete', 'admin.lock.a'],
      ['delete', 'admin.lock.b'],
    ]);
  });

  it("releases every lock of a user (password reset)", async () => {
    sanity.client.fetch.mockResolvedValueOnce(['admin.lock.a']);
    expect(await releaseLocksOf('admin.user.x')).toBe(1);
    expect(await releaseLocksOf('')).toBe(0);
  });
});

describe('editorPresence action', () => {
  it('returns the lock holder and review status', async () => {
    sanity.client.fetch.mockImplementation(async (query: string) => {
      if (query.includes('userId, name, heartbeatAt')) return { _id: 'admin.lock.aiWork-1', _rev: 'r', ...other, heartbeatAt: new Date().toISOString() };
      if (query.includes('_type == $type])')) return 1; // the document exists with that type
      return null; // no review
    });
    const res = await editorPresence('aiWork-1', 'aiWork');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.holder?.name).toBe('Mehmet');
      expect(res.data.held).toBe(false);
      expect(res.data.review).toBeNull();
    }
  });

  it('writes no lock when the id is not a document of that type', async () => {
    sanity.client.fetch.mockImplementation(async (query: string, params: Record<string, unknown>) => {
      if (query.includes('_type == $type])')) return params.type === 'seoOverride' ? 1 : 0;
      return null;
    });
    // An author may edit aiWork but not seoOverride: passing 'aiWork' for an SEO id must not help.
    const res = await editorPresence('seoOverride-home', 'aiWork');
    expect(res).toEqual({ ok: false, error: 'Belge bulunamadı' });
    expect(sanity.transactions).toHaveLength(0);
  });

  it('checks the edit capability of the type', async () => {
    const res = await editorPresence('seoOverride-home', 'seoOverride');
    expect(res).toEqual({ ok: false, error: 'Bu işlem için yetkiniz yok.' });
  });

  it('rejects unknown types and private ids', async () => {
    expect((await editorPresence('aiWork-1', 'adminUser')).ok).toBe(false);
    expect((await editorPresence('aiWork-1', 'nope')).ok).toBe(false);
    expect((await editorPresence('admin.user.x', 'aiWork')).ok).toBe(false);
    expect(sanity.client.fetch).not.toHaveBeenCalled();
  });
});
