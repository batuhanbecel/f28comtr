import { beforeEach, describe, expect, it, vi } from 'vitest';

import { makeClient } from './sanityMock';

let sanity = makeClient();
const logActivity = vi.fn();
const recordSnapshot = vi.fn(async () => {});
const revalidatePath = vi.fn();

vi.mock('@/lib/admin/client', () => ({ adminClient: () => sanity.client }));
vi.mock('@/lib/admin/activity', () => ({
  logActivity: (...args: unknown[]) => logActivity(...args),
  SYSTEM_ACTOR: { id: 'system', name: 'Zamanlayıcı' },
}));
vi.mock('@/lib/admin/snapshots', () => ({ recordSnapshot: (...args: unknown[]) => recordSnapshot(...(args as [])) }));
vi.mock('next/server', () => ({ after: (fn: () => unknown) => void fn() }));
vi.mock('next/cache', () => ({ revalidatePath: (...args: unknown[]) => revalidatePath(...args) }));

import {
  assertDocId,
  assertPrivateId,
  describeReferrers,
  docLabel,
  findReferrers,
  isContentDocId,
  publishDocument,
  unpublishDocument,
} from '@/lib/admin/docs';

const user = { id: 'admin.user.11111111-2222-4333-8444-555555555555', name: 'Ayşe' };

beforeEach(() => {
  sanity = makeClient();
  vi.clearAllMocks();
});

describe('assertDocId', () => {
  it('accepts plain content ids', () => {
    expect(assertDocId('aiWork-abc')).toBe('aiWork-abc');
    expect(assertDocId('homeV2PageCopy')).toBe('homeV2PageCopy');
    expect(assertDocId('3f1c2a9e-1b2c-4d5e-8f90-123456789abc')).toBe('3f1c2a9e-1b2c-4d5e-8f90-123456789abc');
  });

  it('rejects drafts, the private admin namespace, ".." and junk', () => {
    for (const bad of ['drafts.x', 'admin.user.x', 'admin.trash.1', 'admin.', 'a..b', '', '-x', 'a b', 'x'.repeat(129), null, 42, undefined]) {
      expect(() => assertDocId(bad)).toThrow('Geçersiz belge kimliği');
      expect(isContentDocId(bad)).toBe(false);
    }
  });
});

describe('assertPrivateId', () => {
  it('accepts ids under the expected prefix', () => {
    expect(assertPrivateId('admin.trash.3f1c2a9e-1b2c-4d5e-8f90-123456789abc', 'admin.trash.')).toMatch(/^admin\.trash\./);
    expect(assertPrivateId('admin.user.11111111-2222-4333-8444-555555555555', 'admin.user.')).toBeTruthy();
    expect(assertPrivateId('admin.snaps.homeV2PageCopy', 'admin.snaps.')).toBe('admin.snaps.homeV2PageCopy');
  });

  it('rejects other prefixes, empty rests, ".." and bad characters', () => {
    const cases: [unknown, Parameters<typeof assertPrivateId>[1]][] = [
      ['admin.user.x', 'admin.trash.'],
      ['admin.trash.', 'admin.trash.'],
      ['admin.trash..x', 'admin.trash.'],
      ['admin.trash.a b', 'admin.trash.'],
      ['admin.trash.-x', 'admin.trash.'],
      ['aiWork-1', 'admin.msg.'],
      [`admin.msg.${'x'.repeat(130)}`, 'admin.msg.'],
      [7, 'admin.msg.'],
    ];
    for (const [id, prefix] of cases) expect(() => assertPrivateId(id, prefix)).toThrow('Geçersiz belge kimliği');
  });
});

describe('docLabel', () => {
  it('follows coalesce(brand — title, fullName, title, name, pageKey) and falls back to the type label', () => {
    expect(docLabel({ brand: 'Nike', title: 'Air' })).toBe('Nike — Air');
    expect(docLabel({ fullName: 'Ada Lovelace', title: 'x' })).toBe('Ada Lovelace');
    expect(docLabel({ title: 'Kampanya' })).toBe('Kampanya');
    expect(docLabel({ brand: 'Nike' })).toBe('Nike');
    expect(docLabel({ pageKey: 'home' })).toBe('home');
    expect(docLabel({ _type: 'aiWork' })).toBe('AI çalışma');
    expect(docLabel(null, 'photographer')).toBe('Sanatçı');
  });
});

describe('findReferrers / describeReferrers', () => {
  it('queries without self, draft and admin.**, and maps fallback labels through TYPE_LABELS', async () => {
    sanity.client.fetch.mockResolvedValueOnce([
      { _id: 'aiWork-1', _type: 'aiWork', label: 'Nike — Air' },
      { _id: 'drafts.aiWork-1', _type: 'aiWork', label: 'Nike — Air' },
      { _id: 'homeV2PageCopy', _type: 'homeV2PageCopy', label: 'homeV2PageCopy' },
    ]);
    const refs = await findReferrers('artist-1');
    const [query, params] = sanity.client.fetch.mock.calls[0];
    expect(query).toContain('!(_id in path("admin.**"))');
    expect(params).toEqual({ id: 'artist-1', draft: 'drafts.artist-1' });
    expect(refs[2]).toEqual({ id: 'homeV2PageCopy', type: 'homeV2PageCopy', label: 'Anasayfa' });
    expect(describeReferrers(refs)).toBe('AI çalışma “Nike — Air”, Anasayfa');
  });

  it('rejects private ids before querying', async () => {
    await expect(findReferrers('admin.user.x')).rejects.toThrow('Geçersiz belge kimliği');
    expect(sanity.client.fetch).not.toHaveBeenCalled();
  });
});

describe('publishDocument', () => {
  it('copies the draft over published in one guarded transaction, then snapshots and logs', async () => {
    sanity.client.fetch.mockResolvedValueOnce({
      draft: { _id: 'drafts.aiWork-1', _type: 'aiWork', _rev: 'r1', brand: 'Nike', title: 'Air', slug: { current: 'nike-air' } },
      published: null,
    });
    await publishDocument('aiWork-1', 'aiWork', user);
    const tx = sanity.transactions[0];
    expect(tx.ops[0]).toEqual(['patch', 'drafts.aiWork-1', [['ifRevisionId', 'r1']]]);
    expect(tx.ops[1][0]).toBe('createOrReplace');
    expect((tx.ops[1][1] as { _id: string })._id).toBe('aiWork-1');
    expect(tx.ops[2]).toEqual(['delete', 'drafts.aiWork-1']);
    expect(recordSnapshot).toHaveBeenCalledWith(expect.objectContaining({ _id: 'aiWork-1' }), user);
    expect(logActivity).toHaveBeenCalledWith(user, {
      action: 'publish',
      targetId: 'aiWork-1',
      targetType: 'aiWork',
      label: 'Nike — Air',
    });
  });

  it('logs the system actor when none is given and maps 409 to Turkish', async () => {
    sanity.client.fetch.mockResolvedValueOnce({
      draft: { _id: 'drafts.aiWork-1', _type: 'aiWork', _rev: 'r1', brand: 'Nike' },
      published: null,
    });
    await publishDocument('aiWork-1', 'aiWork');
    expect(logActivity.mock.calls[0][0]).toEqual({ id: 'system', name: 'Zamanlayıcı' });

    sanity.client.fetch.mockResolvedValueOnce({ draft: { _id: 'drafts.aiWork-1', _type: 'aiWork', _rev: 'r1' }, published: null });
    sanity.state.commitError = Object.assign(new Error('conflict'), { statusCode: 409 });
    await expect(publishDocument('aiWork-1', 'aiWork', user)).rejects.toThrow('Belge başka yerde değişti, yeniden yükleyin.');
  });
});

describe('unpublishDocument', () => {
  const published = { _id: 'photographer-1', _type: 'photographer', _rev: 'p1', fullName: 'Ada', slug: { current: 'ada' } };

  it('refuses while any document references it (draft strong refs make Sanity answer 409 too)', async () => {
    sanity.client.fetch
      .mockResolvedValueOnce({ published, draft: null })
      .mockResolvedValueOnce([
        { _id: 'drafts.aiWork-9', _type: 'aiWork', label: 'Taslak iş' },
        { _id: 'productionProject-2', _type: 'productionProject', label: 'Film' },
      ]);
    const err = await unpublishDocument('photographer-1', 'photographer', user).catch((e: Error) => e);
    expect(String(err)).toContain('Önce şu yerlerden kaldırın');
    expect(String(err)).toContain('Taslak iş');
    expect(String(err)).toContain('Film');
    expect(sanity.transactions).toHaveLength(0);
  });

  it('turns the published doc into a draft and deletes it in one transaction', async () => {
    sanity.client.fetch.mockResolvedValueOnce({ published, draft: null }).mockResolvedValueOnce([]);
    await unpublishDocument('photographer-1', 'photographer', user);
    const ops = sanity.transactions[0].ops;
    expect(ops[0][0]).toBe('createIfNotExists');
    expect(ops[0][1]).toEqual({ _id: 'drafts.photographer-1', _type: 'photographer', fullName: 'Ada', slug: { current: 'ada' } });
    expect(ops[1]).toEqual(['patch', 'photographer-1', [['ifRevisionId', 'p1']]]);
    expect(ops[2]).toEqual(['delete', 'photographer-1']);
    expect(logActivity).toHaveBeenCalledWith(user, expect.objectContaining({ action: 'unpublish', targetId: 'photographer-1' }));
    expect(revalidatePath).toHaveBeenCalled();
  });

  it('fails when the document is not published or the type differs', async () => {
    sanity.client.fetch.mockResolvedValueOnce({ published: null, draft: { _id: 'drafts.x', _type: 'aiWork' } });
    await expect(unpublishDocument('x', 'aiWork', user)).rejects.toThrow('Belge yayında değil.');
    sanity.client.fetch.mockResolvedValueOnce({ published, draft: null });
    await expect(unpublishDocument('photographer-1', 'aiWork', user)).rejects.toThrow('Belge türü uyuşmuyor');
  });
});
