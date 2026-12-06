// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { makeClient } from './sanityMock';

const sanity = makeClient();
vi.mock('@/lib/admin/client', () => ({ adminClient: () => sanity.client }));
const logActivity = vi.fn();
vi.mock('@/lib/admin/activity', () => ({ logActivity: (...a: unknown[]) => logActivity(...a) }));
vi.mock('@/lib/admin/auth', async () => {
  const { can } = await import('@/lib/admin/permissions');
  return {
    assertCan: (u: { role: never }, cap: never) => {
      if (!can(u.role, cap)) throw new Error('Bu işlem için yetkiniz yok.');
    },
  };
});
const revalidateDocument = vi.fn();
vi.mock('@/lib/admin/docs', () => ({
  CONFLICT_MESSAGE: 'Belge başka yerde değişti, yeniden yükleyin.',
  revalidateDocument: (...a: unknown[]) => revalidateDocument(...a),
}));

import { planReplace, refPaths, replaceAsset } from '@/lib/admin/mediaReplace';

const OLD = 'image-0123456789abcdef0123456789abcdef01234567-1200x800-jpg';
const NEW = 'image-fedcba9876543210fedcba9876543210fedcba98-2000x1000-png';
const ref = (id: string) => ({ _type: 'reference', _ref: id });
const editor = { id: 'e', name: 'Editör', role: 'editor', mustChangePassword: false } as never;
const author = { id: 'w', name: 'Yazar', role: 'author', mustChangePassword: false } as never;

const work = {
  _id: 'aiWork-1',
  _rev: 'r1',
  _type: 'aiWork',
  slug: { current: 'is-1' },
  cover: { _type: 'image', asset: ref(OLD), hotspot: { x: 0.5 } },
  images: [
    { _key: 'k1', _type: 'image', asset: ref(OLD) },
    { _key: 'k2', _type: 'image', asset: ref('image-other-1x1-jpg') },
  ],
  credits: [{ role: 'x', person: ref('photographer-1') }],
};
const draft = { ...work, _id: 'drafts.aiWork-1', _rev: 'r2', images: [{ _type: 'image', asset: ref(OLD) }] };

const assets = { old: { _id: OLD, originalFilename: 'eski.jpg', altText: 'Eski alt' }, next: { _id: NEW, originalFilename: 'yeni.png' } };

beforeEach(() => {
  sanity.client.fetch.mockReset();
  sanity.transactions.length = 0;
  sanity.state.commitError = null;
  logActivity.mockClear();
  revalidateDocument.mockClear();
});

describe('refPaths', () => {
  it('finds every reference to the asset, by _key where possible', () => {
    expect(refPaths(work, OLD)).toEqual(['cover.asset._ref', 'images[_key=="k1"].asset._ref']);
    expect(refPaths(draft, OLD)).toEqual(['cover.asset._ref', 'images[0].asset._ref']);
  });
  it('ignores other ids, top-level _ref and unsafe keys', () => {
    expect(refPaths(work, NEW)).toEqual([]);
    expect(refPaths({ _ref: OLD }, OLD)).toEqual([]);
    expect(refPaths({ list: [{ _key: 'a"]x', asset: ref(OLD) }] }, OLD)).toEqual(['list[0].asset._ref']);
    expect(refPaths({ 'bad-field': { asset: ref(OLD) } }, OLD)).toEqual([]);
  });
});

describe('planReplace', () => {
  it('needs media.replace and two different valid assets', async () => {
    await expect(planReplace(OLD, NEW, author)).rejects.toThrow('yetkiniz yok');
    await expect(planReplace(OLD, 'drafts.x', editor)).rejects.toThrow('Geçersiz yeni görsel');
    await expect(planReplace(OLD, OLD, editor)).rejects.toThrow('aynı dosya');
  });
  it('counts documents, references and distinct items', async () => {
    sanity.client.fetch.mockResolvedValueOnce(assets).mockResolvedValueOnce([work, draft]);
    expect(await planReplace(OLD, NEW, editor)).toEqual({ docs: 2, refs: 4, items: 1 });
    expect(sanity.client.fetch.mock.calls[1][0]).toContain('!(_id in path("admin.**"))');
    expect(sanity.transactions).toHaveLength(0);
  });
  it('reports a missing new asset', async () => {
    sanity.client.fetch.mockResolvedValueOnce({ old: assets.old });
    await expect(planReplace(OLD, NEW, editor)).rejects.toThrow('Yeni görsel bulunamadı');
  });
});

describe('replaceAsset', () => {
  it('refuses when the confirmed count changed', async () => {
    sanity.client.fetch.mockResolvedValueOnce(assets).mockResolvedValueOnce([work, draft]);
    await expect(replaceAsset(OLD, NEW, 1, editor)).rejects.toThrow('Kullanım sayısı değişti');
    expect(sanity.transactions).toHaveLength(0);
  });

  it('re-points all references in one guarded transaction', async () => {
    sanity.client.fetch.mockResolvedValueOnce(assets).mockResolvedValueOnce([work, draft]);
    const plan = await replaceAsset(OLD, NEW, 2, editor);
    expect(plan).toEqual({ docs: 2, refs: 4, items: 1 });
    expect(sanity.transactions).toHaveLength(1);
    expect(sanity.transactions[0].ops).toEqual([
      ['patch', 'aiWork-1', [['ifRevisionId', 'r1'], ['set', { 'cover.asset._ref': NEW, 'images[_key=="k1"].asset._ref': NEW }]]],
      ['patch', 'drafts.aiWork-1', [['ifRevisionId', 'r2'], ['set', { 'cover.asset._ref': NEW, 'images[0].asset._ref': NEW }]]],
      ['patch', NEW, [['setIfMissing', { altText: 'Eski alt' }]]],
    ]);
    // Only the published copy refreshes public pages.
    expect(revalidateDocument).toHaveBeenCalledTimes(1);
    expect(revalidateDocument.mock.calls[0][0]).toMatchObject({ _id: 'aiWork-1' });
    expect(logActivity).toHaveBeenCalledWith(editor, expect.objectContaining({ action: 'media_replace', targetId: NEW }));
  });

  it('turns a revision conflict into the Turkish conflict message', async () => {
    sanity.client.fetch.mockResolvedValueOnce(assets).mockResolvedValueOnce([work]);
    sanity.state.commitError = Object.assign(new Error('rev mismatch'), { statusCode: 409 });
    await expect(replaceAsset(OLD, NEW, 1, editor)).rejects.toThrow('Belge başka yerde değişti');
    expect(logActivity).not.toHaveBeenCalled();
  });

  it('refuses when nothing uses the asset', async () => {
    sanity.client.fetch.mockResolvedValueOnce(assets).mockResolvedValueOnce([]);
    await expect(replaceAsset(OLD, NEW, 0, editor)).rejects.toThrow('hiçbir içerikte kullanılmıyor');
  });
});
