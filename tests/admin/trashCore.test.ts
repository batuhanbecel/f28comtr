import { beforeEach, describe, expect, it, vi } from 'vitest';

import { makeClient } from './sanityMock';

let sanity = makeClient();
const logActivity = vi.fn();
const revalidatePath = vi.fn();

vi.mock('@/lib/admin/client', () => ({ adminClient: () => sanity.client }));
vi.mock('@/lib/admin/activity', () => ({
  logActivity: (...args: unknown[]) => logActivity(...args),
  SYSTEM_ACTOR: { id: 'system', name: 'Zamanlayıcı' },
}));
vi.mock('@/lib/admin/snapshots', () => ({ recordSnapshot: vi.fn(async () => {}) }));
vi.mock('next/server', () => ({ after: (fn: () => unknown) => void fn() }));
vi.mock('next/cache', () => ({ revalidatePath: (...args: unknown[]) => revalidatePath(...args) }));

import { buildTrashDoc, collectRefs, purgeExpiredTrash, TRASH_DAYS, trashDocument, type TrashDoc } from '@/lib/admin/trashCore';

const user = { id: 'admin.user.11111111-2222-4333-8444-555555555555', name: 'Ayşe' };

beforeEach(() => {
  sanity = makeClient();
  vi.clearAllMocks();
});

describe('collectRefs', () => {
  it('walks nested arrays and objects, splits asset refs and dedupes in document order', () => {
    const value = {
      artist: { _type: 'reference', _ref: 'artist-1' },
      cover: { asset: { _ref: 'image-abc-100x100-jpg' } },
      gallery: [
        { _key: 'a', image: { asset: { _ref: 'image-def-10x10-png' } } },
        { _key: 'b', credits: [{ person: { _ref: 'artist-2' } }, { person: { _ref: 'artist-1' } }] },
      ],
      video: { asset: { _ref: 'file-xyz-mp4' } },
      empty: { _ref: '' },
      nums: [1, 'x', null],
    };
    expect(collectRefs(value)).toEqual({
      refIds: ['artist-1', 'artist-2'],
      assetRefs: ['image-abc-100x100-jpg', 'image-def-10x10-png', 'file-xyz-mp4'],
    });
    expect(collectRefs(null)).toEqual({ refIds: [], assetRefs: [] });
  });
});

describe('buildTrashDoc', () => {
  it('stores JSON copies without _rev/_updatedAt, excludes self refs and sets purgeAfter', () => {
    const now = new Date('2026-12-01T00:00:00Z');
    const doc = buildTrashDoc({
      trashId: 'admin.trash.t1',
      id: 'aiWork-1',
      type: 'aiWork',
      published: { _id: 'aiWork-1', _type: 'aiWork', _rev: 'r', _updatedAt: 'u', brand: 'Nike', title: 'Air', slug: { current: 'nike-air' } },
      draft: { _id: 'drafts.aiWork-1', _type: 'aiWork', _rev: 'd', brand: 'Nike', title: 'Air 2', self: { _ref: 'aiWork-1' }, a: { _ref: 'artist-1' } },
      actor: user,
      now,
    });
    expect(doc._type).toBe('adminTrash');
    expect(doc.label).toBe('Nike — Air 2');
    expect(doc.slug).toBe('nike-air');
    expect(JSON.parse(doc.published as string)).not.toHaveProperty('_rev');
    expect(JSON.parse(doc.published as string)).not.toHaveProperty('_updatedAt');
    expect(JSON.parse(doc.draft as string).title).toBe('Air 2');
    expect(doc.refIds).toEqual(['artist-1']);
    expect(doc.deletedBy).toEqual(user);
    expect(new Date(doc.purgeAfter).getTime() - now.getTime()).toBe(TRASH_DAYS * 86_400_000);
    expect(doc).not.toHaveProperty('detached');
  });
});

describe('trashDocument', () => {
  const published = { _id: 'aiPortfolioItem-1', _type: 'aiPortfolioItem', _rev: 'p1', title: 'Görsel' };
  const draft = { _id: 'drafts.aiPortfolioItem-1', _type: 'aiPortfolioItem', _rev: 'd1', title: 'Görsel' };

  it('refuses with a Turkish message while other documents reference it', async () => {
    sanity.client.fetch
      .mockResolvedValueOnce({ published, draft: null })
      .mockResolvedValueOnce([{ _id: 'aiWork-3', _type: 'aiWork', label: 'Nike — Air' }]);
    await expect(trashDocument('aiPortfolioItem-1', 'aiPortfolioItem', user)).rejects.toThrow(
      'Bu içerik başka yerlerde kullanılıyor: AI çalışma “Nike — Air”. Önce oradan kaldırın.',
    );
    expect(sanity.transactions).toHaveLength(0);
  });

  it('moves published + draft into one admin.trash doc with guarded deletes', async () => {
    sanity.client.fetch.mockResolvedValueOnce({ published, draft }).mockResolvedValueOnce([]);
    const { trashId } = await trashDocument('aiPortfolioItem-1', 'aiPortfolioItem', user);
    expect(trashId).toMatch(/^admin\.trash\.[0-9a-f-]{36}$/);
    const ops = sanity.transactions[0].ops;
    expect(ops[0][0]).toBe('create');
    const trash = ops[0][1] as TrashDoc;
    expect(trash._id).toBe(trashId);
    expect(trash.originalId).toBe('aiPortfolioItem-1');
    expect(ops.slice(1)).toEqual([
      ['patch', 'aiPortfolioItem-1', [['ifRevisionId', 'p1']]],
      ['delete', 'aiPortfolioItem-1'],
      ['patch', 'drafts.aiPortfolioItem-1', [['ifRevisionId', 'd1']]],
      ['delete', 'drafts.aiPortfolioItem-1'],
    ]);
    expect(logActivity).toHaveBeenCalledWith(user, expect.objectContaining({ action: 'trash', targetId: 'aiPortfolioItem-1' }));
  });

  it('detachFromScene unsets the item from the home scene in the same transaction', async () => {
    sanity.client.fetch.mockResolvedValueOnce({ published, draft: null }).mockResolvedValueOnce([
      { _id: 'homeV2PageCopy', _type: 'homeV2PageCopy', label: 'homeV2PageCopy' },
      { _id: 'drafts.homeV2PageCopy', _type: 'homeV2PageCopy', label: 'homeV2PageCopy' },
    ]);
    await trashDocument('aiPortfolioItem-1', 'aiPortfolioItem', user, { detachFromScene: true });
    const ops = sanity.transactions[0].ops;
    expect(ops[1]).toEqual(['patch', 'homeV2PageCopy', [['unset', ['aiSceneItems[_ref=="aiPortfolioItem-1"]']]]]);
    expect(ops[2]).toEqual(['patch', 'drafts.homeV2PageCopy', [['unset', ['aiSceneItems[_ref=="aiPortfolioItem-1"]']]]]);
    expect((ops[0][1] as TrashDoc).detached).toEqual([
      { docId: 'homeV2PageCopy', field: 'aiSceneItems' },
      { docId: 'drafts.homeV2PageCopy', field: 'aiSceneItems' },
    ]);
  });

  it('does not detach for other types or without the flag', async () => {
    const home = [{ _id: 'homeV2PageCopy', _type: 'homeV2PageCopy', label: 'homeV2PageCopy' }];
    sanity.client.fetch.mockResolvedValueOnce({ published, draft: null }).mockResolvedValueOnce(home);
    await expect(trashDocument('aiPortfolioItem-1', 'aiPortfolioItem', user)).rejects.toThrow('Anasayfa');
  });

  it('maps errors: missing doc, type mismatch, private id, 409', async () => {
    sanity.client.fetch.mockResolvedValueOnce({ published: null, draft: null });
    await expect(trashDocument('aiWork-1', 'aiWork', user)).rejects.toThrow('Belge bulunamadı');
    sanity.client.fetch.mockResolvedValueOnce({ published, draft: null });
    await expect(trashDocument('aiPortfolioItem-1', 'aiWork', user)).rejects.toThrow('Belge türü uyuşmuyor');
    await expect(trashDocument('admin.user.x', 'adminUser', user)).rejects.toThrow('Geçersiz belge kimliği');
    sanity.client.fetch.mockResolvedValueOnce({ published, draft: null }).mockResolvedValueOnce([]);
    sanity.state.commitError = Object.assign(new Error('conflict'), { statusCode: 409 });
    await expect(trashDocument('aiPortfolioItem-1', 'aiPortfolioItem', user)).rejects.toThrow('Belge başka yerde değişti');
    expect(logActivity).not.toHaveBeenCalled();
  });
});

describe('purgeExpiredTrash', () => {
  it('deletes expired trash docs in batches of 100', async () => {
    const batch = Array.from({ length: 100 }, (_, i) => `admin.trash.${i}`);
    sanity.client.fetch.mockResolvedValueOnce(batch).mockResolvedValueOnce(['admin.trash.x']);
    const n = await purgeExpiredTrash(new Date('2026-12-05T00:00:00Z'));
    expect(n).toBe(101);
    expect(sanity.transactions).toHaveLength(2);
    expect(sanity.transactions[0].ops).toHaveLength(100);
    expect(sanity.transactions[1].ops).toEqual([['delete', 'admin.trash.x']]);
    expect(sanity.client.fetch.mock.calls[0][0]).toContain('path("admin.trash.*")');
    expect(sanity.client.fetch.mock.calls[0][1]).toEqual({ now: '2026-12-05T00:00:00.000Z' });
  });

  it('returns 0 when nothing expired', async () => {
    sanity.client.fetch.mockResolvedValueOnce([]);
    expect(await purgeExpiredTrash(new Date())).toBe(0);
    expect(sanity.transactions).toHaveLength(0);
  });
});
