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

import { restorableFields, stripMissingRefs, summarizeValue, topLevelDiff } from '@/lib/admin/restore.shared';
import {
  emptyTrash,
  listTrash,
  purgeTrash,
  RESTORE_COLLISION_MESSAGE,
  restoreTrash,
  SCENE_WARNING,
  SLUG_DEMOTED_WARNING,
} from '@/lib/admin/trash';

const admin = { id: 'admin.user.11111111-2222-4333-8444-555555555555', name: 'Ayşe', role: 'admin' as const };
const editor = { id: 'admin.user.22222222-2222-4333-8444-555555555555', name: 'Can', role: 'editor' as const };
const author = { id: 'admin.user.33333333-2222-4333-8444-555555555555', name: 'Ece', role: 'author' as const };

beforeEach(() => {
  sanity = makeClient();
  vi.clearAllMocks();
});

describe('stripMissingRefs', () => {
  const missing = new Set(['artist-gone', 'image-gone-10x10-jpg']);

  it('drops array items whose _ref or asset._ref is missing, also in nested arrays', () => {
    const value = {
      images: [
        { _key: 'a', _type: 'image', asset: { _ref: 'image-ok-10x10-jpg' } },
        { _key: 'b', _type: 'image', asset: { _ref: 'image-gone-10x10-jpg' } },
      ],
      photographers: [
        { _key: 'p1', _ref: 'artist-ok' },
        { _key: 'p2', _ref: 'artist-gone' },
      ],
      blocks: [{ _key: 'x', people: [{ _key: 'y', _ref: 'artist-gone' }, { _key: 'z', _ref: 'artist-ok' }] }],
    };
    const r = stripMissingRefs(value, missing);
    expect(r.removed).toBe(3);
    expect(r.value.images.map((i) => i._key)).toEqual(['a']);
    expect(r.value.photographers.map((p) => p._key)).toEqual(['p1']);
    expect(r.value.blocks[0].people).toEqual([{ _key: 'z', _ref: 'artist-ok' }]);
    // input untouched
    expect(value.images).toHaveLength(2);
  });

  it('unsets object fields that hold a missing reference or image asset', () => {
    const value = {
      title: 'X',
      artist: { _type: 'reference', _ref: 'artist-gone' },
      cover: { _type: 'image', asset: { _type: 'reference', _ref: 'image-gone-10x10-jpg' }, alt: 'a' },
      credit: { role: 'Foto', person: { _ref: 'artist-gone' } },
      keep: { _ref: 'artist-ok' },
    };
    const r = stripMissingRefs(value, missing);
    expect(r.removed).toBe(3);
    expect(r.value).toEqual({ title: 'X', credit: { role: 'Foto' }, keep: { _ref: 'artist-ok' } });
  });

  it('returns the same value with nothing missing', () => {
    const value = { a: { _ref: 'x' } };
    expect(stripMissingRefs(value, new Set())).toEqual({ value, removed: 0 });
  });
});

describe('topLevelDiff', () => {
  it('reports added / removed / changed and ignores system keys and null-vs-absent', () => {
    const a = { _id: 'a', _rev: '1', _type: 't', title: 'Eski', year: 2020, tags: ['x'], empty: null, orderRank: 'a' };
    const b = { _id: 'drafts.a', _rev: '2', _type: 't', title: 'Yeni', tags: ['x'], brand: 'Nike', orderRank: 'b' };
    const diff = topLevelDiff(a, b, ['orderRank']);
    expect(diff).toEqual([
      { key: 'title', before: 'Eski', after: 'Yeni', kind: 'changed' },
      { key: 'brand', before: null, after: 'Nike', kind: 'added' },
      { key: 'year', before: 2020, after: null, kind: 'removed' },
    ]);
  });

  it('compares nested values structurally regardless of key order', () => {
    expect(topLevelDiff({ s: { current: 'x', _type: 'slug' } }, { s: { _type: 'slug', current: 'x' } })).toEqual([]);
  });
});

describe('restorableFields', () => {
  it('keeps orderRank and system keys out and nulls keys absent in the revision', () => {
    const revision = { _id: 'drafts.w', _type: 'aiWork', _rev: 'r', _updatedAt: 'u', title: 'Eski', orderRank: '0|a', images: [] };
    const current = { _id: 'w', _type: 'aiWork', title: 'Yeni', brand: 'Nike', orderRank: '0|z', year: 2024 };
    expect(restorableFields(revision, current)).toEqual({ title: 'Eski', images: [], brand: null, year: null });
  });
});

describe('summarizeValue', () => {
  it('shows arrays as counts and truncates long strings', () => {
    const imgs = Array.from({ length: 12 }, (_, i) => ({ _key: String(i), _type: 'image', asset: { _ref: 'image-a-1x1-jpg' } }));
    expect(summarizeValue(imgs)).toBe('12 görsel');
    expect(summarizeValue('x'.repeat(250))).toHaveLength(201);
    expect(summarizeValue({ _type: 'slug', current: 'nike-air' })).toBe('nike-air');
    expect(summarizeValue({ tr: 'Merhaba', en: 'Hello' })).toBe('TR: Merhaba · EN: Hello');
    expect(summarizeValue(null)).toBe('—');
  });
});

/* ── restoreTrash ─────────────────────────────────────────────────────── */

interface World {
  trash: Record<string, unknown> | null;
  existing: number;
  presentIds: string[];
  slugTaken: boolean;
}

function route(world: World) {
  sanity.client.fetch.mockImplementation(async (query: string, params: Record<string, unknown> = {}) => {
    if (query.includes('_type == "adminTrash"][0]')) return world.trash;
    if (query.startsWith('count(*[_id in [$id, $draftId]])')) return world.existing;
    if (query.startsWith('*[_id in $ids]._id')) return (params.ids as string[]).filter((i) => world.presentIds.includes(i));
    if (query.includes('slug.current == $slug')) return world.slugTaken ? 1 : 0;
    throw new Error(`unexpected query: ${query}`);
  });
}

const published = {
  _id: 'aiWork-1',
  _type: 'aiWork',
  _createdAt: '2026-01-01T00:00:00Z',
  brand: 'Nike',
  title: 'Air',
  slug: { _type: 'slug', current: 'nike-air' },
  images: [
    { _key: 'a', _type: 'image', asset: { _ref: 'image-ok-10x10-jpg' } },
    { _key: 'b', _type: 'image', asset: { _ref: 'image-gone-10x10-jpg' } },
  ],
  artist: { _ref: 'artist-gone' },
};

function trashDoc(extra: Record<string, unknown> = {}) {
  return {
    _id: 'admin.trash.abc',
    _rev: 'trash-rev',
    _type: 'adminTrash',
    originalId: 'aiWork-1',
    originalType: 'aiWork',
    label: 'Nike — Air',
    slug: 'nike-air',
    published: JSON.stringify(published),
    draft: null,
    refIds: ['artist-gone'],
    assetRefs: ['image-ok-10x10-jpg', 'image-gone-10x10-jpg'],
    deletedAt: '2026-12-01T00:00:00Z',
    deletedBy: { id: admin.id, name: admin.name },
    purgeAfter: '2026-12-31T00:00:00Z',
    ...extra,
  };
}

describe('restoreTrash', () => {
  it('refuses when the original id (or its draft) exists again, without writing', async () => {
    route({ trash: trashDoc(), existing: 1, presentIds: [], slugTaken: false });
    await expect(restoreTrash('admin.trash.abc', admin)).rejects.toThrow(RESTORE_COLLISION_MESSAGE);
    expect(sanity.transactions).toHaveLength(0);
    expect(logActivity).not.toHaveBeenCalled();
  });

  it('restores published, strips missing refs/assets, deletes the trash doc with ifRevisionId', async () => {
    route({ trash: trashDoc(), existing: 0, presentIds: ['image-ok-10x10-jpg'], slugTaken: false });
    const r = await restoreTrash('admin.trash.abc', admin);
    expect(r.asDraft).toBe(false);
    expect(r.warnings).toEqual(['2 referans artık yok, çıkarıldı.']);
    const ops = sanity.transactions[0].ops;
    expect(ops[0][0]).toBe('create');
    const created = ops[0][1] as Record<string, unknown>;
    expect(created._id).toBe('aiWork-1');
    expect(created._type).toBe('aiWork');
    expect(created._createdAt).toBeUndefined();
    expect(created.artist).toBeUndefined();
    expect((created.images as unknown[]).length).toBe(1);
    expect(ops[1]).toEqual(['patch', 'admin.trash.abc', [['ifRevisionId', 'trash-rev']]]);
    expect(ops[2]).toEqual(['delete', 'admin.trash.abc']);
    expect(logActivity).toHaveBeenCalledWith(admin, expect.objectContaining({ action: 'restore', targetId: 'aiWork-1' }));
    expect(revalidatePath).toHaveBeenCalled();
  });

  it('demotes the published copy to a draft when its slug is taken', async () => {
    route({ trash: trashDoc(), existing: 0, presentIds: ['image-ok-10x10-jpg', 'image-gone-10x10-jpg', 'artist-gone'], slugTaken: true });
    const r = await restoreTrash('admin.trash.abc', editor);
    expect(r.asDraft).toBe(true);
    expect(r.warnings).toContain(SLUG_DEMOTED_WARNING);
    const creates = sanity.transactions[0].ops.filter((o) => o[0] === 'create').map((o) => (o[1] as { _id: string })._id);
    expect(creates).toEqual(['drafts.aiWork-1']);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('warns that detached home-scene items are not re-added', async () => {
    route({
      trash: trashDoc({ originalType: 'aiPortfolioItem', published: JSON.stringify({ _id: 'p1', _type: 'aiPortfolioItem' }), originalId: 'p1', refIds: [], assetRefs: [], detached: [{ docId: 'homeV2PageCopy', field: 'aiSceneItems' }] }),
      existing: 0,
      presentIds: [],
      slugTaken: false,
    });
    const r = await restoreTrash('admin.trash.abc', admin);
    expect(r.warnings).toEqual([SCENE_WARNING]);
  });

  it('maps a 409 on commit to a Turkish message', async () => {
    route({ trash: trashDoc(), existing: 0, presentIds: ['image-ok-10x10-jpg', 'image-gone-10x10-jpg', 'artist-gone'], slugTaken: false });
    sanity.state.commitError = Object.assign(new Error('conflict'), { statusCode: 409 });
    await expect(restoreTrash('admin.trash.abc', admin)).rejects.toThrow(/sayfayı yenileyin/);
  });

  it('rejects ids outside admin.trash. and authors', async () => {
    await expect(restoreTrash('aiWork-1', admin)).rejects.toThrow('Geçersiz belge kimliği');
    await expect(restoreTrash('admin.trash.abc', author)).rejects.toThrow('Bu işlem için yetkiniz yok.');
  });
});

describe('purgeTrash / emptyTrash / listTrash', () => {
  it('needs trash.purge: an editor cannot purge or empty', async () => {
    await expect(purgeTrash(['admin.trash.a'], editor)).rejects.toThrow('Bu işlem için yetkiniz yok.');
    await expect(emptyTrash(editor)).rejects.toThrow('Bu işlem için yetkiniz yok.');
    expect(sanity.client.fetch).not.toHaveBeenCalled();
  });

  it('deletes only existing trash docs and logs purge', async () => {
    sanity.client.fetch.mockResolvedValueOnce([{ _id: 'admin.trash.a', originalId: 'w', originalType: 'aiWork', label: 'W' }]);
    const r = await purgeTrash(['admin.trash.a', 'admin.trash.a'], admin);
    expect(r.purged).toBe(1);
    expect(sanity.transactions[0].ops).toEqual([['delete', 'admin.trash.a']]);
    expect(logActivity).toHaveBeenCalledWith(admin, expect.objectContaining({ action: 'purge', targetId: 'w' }));
    await expect(purgeTrash(['drafts.x'], admin)).rejects.toThrow('Geçersiz belge kimliği');
  });

  it('empties in batches', async () => {
    sanity.client.fetch.mockResolvedValueOnce(['admin.trash.a', 'admin.trash.b']);
    const r = await emptyTrash(admin);
    expect(r.purged).toBe(2);
    expect(sanity.transactions[0].ops).toEqual([
      ['delete', 'admin.trash.a'],
      ['delete', 'admin.trash.b'],
    ]);
  });

  it('passes a validated type filter', async () => {
    sanity.client.fetch.mockResolvedValue([]);
    await listTrash({ type: 'aiWork' });
    expect(sanity.client.fetch.mock.calls[0][1]).toEqual({ type: 'aiWork' });
    await listTrash({ type: 'x") || true || ("' });
    expect(sanity.client.fetch.mock.calls[1][1]).toEqual({ type: null });
  });
});
