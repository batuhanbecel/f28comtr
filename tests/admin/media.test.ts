import { beforeEach, describe, expect, it, vi } from 'vitest';

const fetchMock = vi.fn();
const deleteMock = vi.fn(async () => ({}));
const commit = vi.fn(async () => ({}));
const patchOps: unknown[][] = [];
const logActivity = vi.fn();

vi.mock('@/lib/admin/client', () => ({
  adminClient: () => ({
    fetch: fetchMock,
    delete: deleteMock,
    patch: () => {
      const p = {
        set: (v: unknown) => (patchOps.push(['set', v]), p),
        unset: (v: unknown) => (patchOps.push(['unset', v]), p),
        commit,
      };
      return p;
    },
  }),
}));
vi.mock('@/lib/admin/activity', () => ({
  logActivity: (...a: unknown[]) => logActivity(...a),
  istanbulDay: () => '2026-12-05',
}));

let currentUser: { id: string; name: string; role: string } = { id: 'u', name: 'Yazar', role: 'author' };
vi.mock('@/lib/admin/auth', async () => {
  const { can } = await import('@/lib/admin/permissions');
  return {
    requireAdmin: async () => currentUser,
    assertCan: (u: { role: never }, cap: never) => {
      if (!can(u.role, cap)) throw new Error('Bu işlem için yetkiniz yok.');
    },
  };
});

import {
  bulkDeleteMediaAction,
  deleteMediaAction,
  listMediaAction,
  updateMediaMetaAction,
} from '@/app/admin/(panel)/media/actions';
import { bulkDeleteUnused, deleteAsset, listMedia, monthStartIso } from '@/lib/admin/media';
import { ASSET_ID_RE, formatBytes, sanitizeMeta } from '@/lib/admin/media.shared';

const ID = 'image-0123456789abcdef0123456789abcdef01234567-1200x800-jpg';
const actor = { id: 'u', name: 'Yazar' };

beforeEach(() => {
  vi.clearAllMocks();
  patchOps.length = 0;
  currentUser = { id: 'u', name: 'Yazar', role: 'author' };
});

describe('ASSET_ID_RE', () => {
  it('accepts image asset ids', () => {
    expect(ASSET_ID_RE.test(ID)).toBe(true);
    expect(ASSET_ID_RE.test('image-abc123-10x10-png')).toBe(true);
  });
  it('rejects other ids', () => {
    for (const bad of ['', 'file-abc-pdf', 'drafts.aiWork-1', 'admin.user.x', 'image-xyz-1x1-jpg', `${ID}\n`, `${ID}/../x`, 'image-abc-10x10-jp g']) {
      expect(ASSET_ID_RE.test(bad)).toBe(false);
    }
  });
});

describe('sanitizeMeta', () => {
  it('trims and nulls empties', () => {
    expect(sanitizeMeta({ title: '  Merhaba ', altText: '   ', description: '' })).toEqual({
      title: 'Merhaba',
      altText: null,
      description: null,
    });
  });
  it('caps lengths', () => {
    const m = sanitizeMeta({ title: 'a'.repeat(500), altText: 'b'.repeat(500), description: 'c'.repeat(2000) });
    expect(m.title).toHaveLength(200);
    expect(m.altText).toHaveLength(300);
    expect(m.description).toHaveLength(1000);
  });
  it('ignores non-strings and junk input', () => {
    expect(sanitizeMeta({ title: 5 })).toEqual({ title: null, altText: null, description: null });
    expect(sanitizeMeta(null)).toEqual({ title: null, altText: null, description: null });
  });
});

describe('formatBytes', () => {
  it('formats in Turkish', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(812)).toBe('812 B');
    expect(formatBytes(2048)).toBe('2 KB');
    expect(formatBytes(4.2 * 1024 * 1024)).toBe('4,2 MB');
    expect(formatBytes(150 * 1024)).toBe('150 KB');
    expect(formatBytes(-1)).toBe('0 B');
  });
});

describe('deleteAsset', () => {
  it('refuses used assets and never deletes', async () => {
    fetchMock.mockResolvedValueOnce({ uses: 3, trash: 0, exists: 1, name: 'a.jpg' });
    await expect(deleteAsset(ID, actor)).rejects.toThrow('Bu görsel 3 yerde kullanılıyor; önce oradan kaldırın.');
    expect(deleteMock).not.toHaveBeenCalled();
    expect(logActivity).not.toHaveBeenCalled();
  });
  it('refuses assets kept by the trash', async () => {
    fetchMock.mockResolvedValueOnce({ uses: 0, trash: 2, exists: 1 });
    await expect(deleteAsset(ID, actor)).rejects.toThrow('Çöp Kutusu');
    expect(deleteMock).not.toHaveBeenCalled();
  });
  it('refuses a missing asset', async () => {
    fetchMock.mockResolvedValueOnce({ uses: 0, trash: 0, exists: 0 });
    await expect(deleteAsset(ID, actor)).rejects.toThrow('Görsel bulunamadı.');
    expect(deleteMock).not.toHaveBeenCalled();
  });
  it('deletes an unused asset and logs it', async () => {
    fetchMock.mockResolvedValueOnce({ uses: 0, trash: 0, exists: 1, name: 'a.jpg' });
    await deleteAsset(ID, actor);
    expect(deleteMock).toHaveBeenCalledWith(ID);
    expect(logActivity).toHaveBeenCalledWith(actor, expect.objectContaining({ action: 'media_delete', targetId: ID, label: 'a.jpg' }));
  });
  it('maps a 409 to the in-use message', async () => {
    fetchMock.mockResolvedValueOnce({ uses: 0, trash: 0, exists: 1 });
    deleteMock.mockRejectedValueOnce(Object.assign(new Error('conflict'), { statusCode: 409 }));
    await expect(deleteAsset(ID, actor)).rejects.toThrow('önce oradan kaldırın');
    expect(logActivity).not.toHaveBeenCalled();
  });
  it('rejects a malformed id before any query', async () => {
    await expect(deleteAsset('drafts.x', actor)).rejects.toThrow('Geçersiz görsel.');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('bulkDeleteUnused', () => {
  it('reports done and failed per id', async () => {
    const other = 'image-aaaa-10x10-png';
    fetchMock
      .mockResolvedValueOnce({ uses: 0, trash: 0, exists: 1 })
      .mockResolvedValueOnce({ uses: 1, trash: 0, exists: 1 });
    const res = await bulkDeleteUnused([ID, other, ID], actor);
    expect(res.ok).toBe(false);
    expect(res.done).toEqual([ID]);
    expect(res.failed).toEqual([{ id: other, label: other, error: expect.stringContaining('1 yerde') }]);
    expect(deleteMock).toHaveBeenCalledTimes(1);
  });
});

describe('listMedia', () => {
  it('passes search params and the unused filter', async () => {
    fetchMock.mockResolvedValueOnce({ items: [], total: 0 });
    await listMedia({ q: 'kapak*', filter: 'unused', page: 2, sort: 'big' });
    const [query, params] = fetchMock.mock.calls[0];
    expect(params.q).toBe('kapak');
    expect(params.qm).toBe('kapak*');
    expect(query).toContain('adminTrash');
    expect(query).toContain('order(size desc');
    expect(query).toContain('[48...96]');
  });
  it('maps rows and computes the page count', async () => {
    fetchMock.mockResolvedValueOnce({
      items: [{ _id: ID, url: 'https://cdn.sanity.io/x.jpg', originalFilename: 'a.jpg', size: 10, mimeType: 'image/jpeg', _createdAt: '2026-01-01T00:00:00Z', w: 3, h: 2, uses: 0 }],
      total: 100,
    });
    const res = await listMedia({});
    expect(res.pageCount).toBe(3);
    expect(res.rows[0]).toMatchObject({ id: ID, filename: 'a.jpg', width: 3, height: 2, uses: 0 });
  });
  it('month filter starts at the Istanbul month', () => {
    expect(monthStartIso()).toBe('2026-12-01T00:00:00+03:00');
  });
});

describe('media actions', () => {
  it('forbids delete for an author with the Turkish message', async () => {
    const res = await deleteMediaAction(ID);
    expect(res).toEqual({ ok: false, error: 'Bu işlem için yetkiniz yok.' });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(deleteMock).not.toHaveBeenCalled();
  });
  it('forbids bulk delete for an author', async () => {
    const res = await bulkDeleteMediaAction([ID]);
    expect(res.ok).toBe(false);
    expect(res.error).toBe('Bu işlem için yetkiniz yok.');
    expect(deleteMock).not.toHaveBeenCalled();
  });
  it('lets an author view and edit metadata', async () => {
    fetchMock.mockResolvedValueOnce({ items: [], total: 0 });
    expect((await listMediaAction({})).ok).toBe(true);
    const res = await updateMediaMetaAction(ID, { title: ' T ', altText: '', description: 'd' });
    expect(res).toEqual({ ok: true, data: { title: 'T', altText: null, description: 'd' } });
    expect(patchOps).toContainEqual(['set', { title: 'T', description: 'd' }]);
    expect(patchOps).toContainEqual(['unset', ['altText']]);
  });
  it('rejects invalid ids', async () => {
    currentUser = { id: 'u', name: 'Ed', role: 'editor' };
    expect(await deleteMediaAction('nope')).toEqual({ ok: false, error: 'Geçersiz görsel.' });
    expect((await bulkDeleteMediaAction([ID, 'bad'])).ok).toBe(false);
    expect(deleteMock).not.toHaveBeenCalled();
  });
  it('lets an editor delete an unused asset', async () => {
    currentUser = { id: 'u', name: 'Ed', role: 'editor' };
    fetchMock.mockResolvedValueOnce({ uses: 0, trash: 0, exists: 1 });
    expect(await deleteMediaAction(ID)).toEqual({ ok: true });
    expect(deleteMock).toHaveBeenCalledWith(ID);
  });
});
