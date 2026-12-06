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
const logActivity = vi.fn();

vi.mock('@/lib/admin/client', () => ({ adminClient: () => sanity.client }));
vi.mock('@/lib/admin/activity', () => ({
  logActivity: (...a: unknown[]) => logActivity(...a),
  SYSTEM_ACTOR: { id: 'system', name: 'Sistem' },
}));
vi.mock('next/server', () => ({ after: (fn: () => unknown) => void fn() }));
vi.mock('@/lib/admin/auth', () => ({
  requireAdmin: vi.fn(async () => user()),
  assertCan: (u: { role: AdminRole }, cap: Capability) => {
    if (!can(u.role, cap)) throw new Error('Bu işlem için yetkiniz yok.');
  },
}));

import { duplicateDocumentAction } from '@/app/admin/_lib/editorActions';
import { duplicateDocument, freeCopySlug } from '@/lib/admin/duplicate';
import {
  buildDuplicate,
  copySlugCandidates,
  DUPLICATE_SLUG_MAX,
  isDuplicateType,
  pickFreeSlug,
  slugMaxFor,
  slugOf,
  titleFieldFor,
  withCopySuffix,
} from '@/lib/admin/duplicate.shared';

const actor = { id: 'admin.user.a', name: 'Ayşe' };
const UUID = /^drafts\.[0-9a-f-]{36}$/;

beforeEach(() => {
  sanity = makeClient();
  role = 'author';
  vi.clearAllMocks();
});

describe('duplicate helpers', () => {
  it('knows the duplicable types', () => {
    expect(isDuplicateType('aiWork')).toBe(true);
    expect(isDuplicateType('seoOverride')).toBe(true);
    expect(isDuplicateType('homeV2PageCopy')).toBe(false);
  });

  it('adds the " (kopya)" suffix', () => {
    expect(withCopySuffix('Nike')).toBe('Nike (kopya)');
    expect(withCopySuffix('  ')).toBe('İsimsiz (kopya)');
    expect(withCopySuffix('x'.repeat(300), 50)).toHaveLength(50);
  });

  it('picks the title field per type', () => {
    expect(titleFieldFor('aiWork', { title: 'Air', brand: 'Nike' })).toBe('title');
    expect(titleFieldFor('aiWork', { title: ' ', brand: 'Nike' })).toBe('brand');
    expect(titleFieldFor('photographer', {})).toBe('fullName');
    expect(titleFieldFor('seoOverride', {})).toBeNull();
  });

  it('builds slug candidates without stacking "-kopya"', () => {
    expect(copySlugCandidates('nike-air', 3)).toEqual(['nike-air-kopya', 'nike-air-kopya-2', 'nike-air-kopya-3']);
    expect(copySlugCandidates('nike-air-kopya-2', 2)).toEqual(['nike-air-kopya', 'nike-air-kopya-2']);
    expect(copySlugCandidates('', 1)).toEqual(['is-kopya']);
    for (const c of copySlugCandidates('a'.repeat(200))) expect(c.length).toBeLessThanOrEqual(DUPLICATE_SLUG_MAX);
    expect(pickFreeSlug(['a', 'b', 'c'], ['a', 'b'])).toBe('c');
    expect(pickFreeSlug(['a'], ['a'])).toBeNull();
  });

  it('reads slug values', () => {
    expect(slugOf({ slug: { current: ' x ' } })).toBe('x');
    expect(slugOf({ slug: 'y' })).toBe('y');
    expect(slugOf({})).toBeNull();
  });

  it('builds the copy without system fields or orderRank', () => {
    const source = {
      _id: 'drafts.aiWork-1',
      _type: 'aiWork',
      _rev: 'r1',
      _createdAt: 't',
      _updatedAt: 't',
      orderRank: '0|a',
      brand: 'Nike',
      title: 'Air',
      slug: { _type: 'slug', current: 'nike-air' },
      images: [{ _key: 'k1', asset: { _ref: 'image-1' } }],
    };
    const copy = buildDuplicate(source, 'aiWork', 'new', { slug: 'nike-air-kopya', orderRank: '0|b' });
    expect(copy).toEqual({
      _id: 'drafts.new',
      _type: 'aiWork',
      brand: 'Nike',
      title: 'Air (kopya)',
      slug: { _type: 'slug', current: 'nike-air-kopya' },
      orderRank: '0|b',
      images: [{ _key: 'k1', asset: { _ref: 'image-1' } }],
    });
    expect(copy.images).not.toBe(source.images); // deep copy
  });

  it('drops the slug when none is given and pageKey for seoOverride', () => {
    expect(buildDuplicate({ brand: 'N', slug: { current: 'n' } }, 'productionProject', 'x').slug).toBeUndefined();
    const seo = buildDuplicate({ pageKey: 'home', trTitle: 'Ana sayfa' }, 'seoOverride', 'x', { slug: 'ignored' });
    expect(seo.pageKey).toBeUndefined();
    expect(seo.trTitle).toBe('Ana sayfa');
    expect(seo.slug).toBeUndefined();
  });
});

describe('duplicateDocument', () => {
  function mockFetch(doc: Record<string, unknown> | null, taken: string[] = [], nextRank: string | null = null) {
    sanity.client.fetch.mockImplementation(async (query: string) => {
      if (query.startsWith('{"published"')) return { published: null, draft: doc };
      if (query.includes('slug.current in $candidates')) return taken;
      if (query.includes('orderRank > $rank')) return nextRank;
      if (query.includes('order(orderRank desc)')) return '0|i0000f:';
      throw new Error(`unexpected query ${query}`);
    });
  }

  it('creates a draft copy with a free slug and a rank after the source', async () => {
    mockFetch(
      { _id: 'drafts.aiWork-1', _type: 'aiWork', brand: 'Nike', title: 'Air', orderRank: '0|hzzzzz:', slug: { current: 'nike-air' } },
      ['nike-air-kopya'],
      '0|i0000f:',
    );
    const res = await duplicateDocument('aiWork-1', 'aiWork', actor);
    expect(res.id).toMatch(/^[0-9a-f-]{36}$/);
    const [op, doc] = sanity.transactions[0].ops[0] as [string, Record<string, unknown>];
    expect(op).toBe('create');
    expect(doc._id).toMatch(UUID);
    expect(doc.title).toBe('Air (kopya)');
    expect(doc.slug).toEqual({ _type: 'slug', current: 'nike-air-kopya-2' });
    expect(typeof doc.orderRank).toBe('string');
    expect((doc.orderRank as string) > '0|hzzzzz:').toBe(true);
    expect((doc.orderRank as string) < '0|i0000f:').toBe(true);
    expect(logActivity).toHaveBeenCalledWith(actor, expect.objectContaining({ action: 'duplicate', targetType: 'aiWork' }));
  });

  it('puts a copy of an unranked source at the end', async () => {
    mockFetch({ _id: 'photographer-1', _type: 'photographer', fullName: 'Ada', slug: { current: 'ada' } });
    await duplicateDocument('photographer-1', 'photographer', actor);
    const doc = sanity.transactions[0].ops[0][1] as Record<string, unknown>;
    expect(doc.fullName).toBe('Ada (kopya)');
    expect((doc.orderRank as string) > '0|i0000f:').toBe(true);
  });

  it('seoOverride copies leave the page empty', async () => {
    mockFetch({ _id: 'seo-1', _type: 'seoOverride', pageKey: 'home', trTitle: 'Başlık' });
    await duplicateDocument('seo-1', 'seoOverride', actor);
    const doc = sanity.transactions[0].ops[0][1] as Record<string, unknown>;
    expect(doc.pageKey).toBeUndefined();
    expect(doc.trTitle).toBe('Başlık');
    expect(doc.orderRank).toBeUndefined();
  });

  it('refuses missing documents, type mismatches and other types', async () => {
    mockFetch(null);
    await expect(duplicateDocument('aiWork-1', 'aiWork', actor)).rejects.toThrow('Belge bulunamadı');
    mockFetch({ _id: 'x', _type: 'photographer' });
    await expect(duplicateDocument('aiWork-1', 'aiWork', actor)).rejects.toThrow('Belge türü uyuşmuyor');
    await expect(duplicateDocument('aiWork-1', 'homeV2PageCopy', actor)).rejects.toThrow('Bu içerik çoğaltılamaz.');
    await expect(duplicateDocument('admin.user.x', 'aiWork', actor)).rejects.toThrow();
    expect(sanity.transactions).toHaveLength(0);
  });

  it('keeps photographer copy slugs within the schema limit of 64', async () => {
    expect(slugMaxFor('photographer')).toBe(64);
    expect(slugMaxFor('aiWork')).toBe(DUPLICATE_SLUG_MAX);
    sanity.client.fetch.mockResolvedValueOnce([]);
    const slug = await freeCopySlug('photographer', 'a'.repeat(100));
    expect(slug.length).toBeLessThanOrEqual(64);
    expect(slug.endsWith('-kopya')).toBe(true);
    sanity.client.fetch.mockResolvedValueOnce(copySlugCandidates('b'.repeat(100), undefined, 64));
    expect((await freeCopySlug('photographer', 'b'.repeat(100))).length).toBeLessThanOrEqual(64);
  });

  it('falls back to a random tail when every candidate is taken', async () => {
    sanity.client.fetch.mockResolvedValueOnce(copySlugCandidates('nike'));
    const slug = await freeCopySlug('aiWork', 'nike');
    expect(slug).toMatch(/^nike-kopya-[0-9a-f]{6}$/);
  });
});

describe('duplicateDocumentAction', () => {
  it('returns the new editor URL', async () => {
    sanity.client.fetch.mockImplementation(async (query: string) => {
      if (query.startsWith('{"published"')) return { published: { _id: 'aiWork-1', _type: 'aiWork', brand: 'Nike' }, draft: null };
      if (query.includes('slug.current in $candidates')) return [];
      return null;
    });
    const res = await duplicateDocumentAction('aiWork-1', 'aiWork');
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.data.href).toContain(res.data.id);
  });

  it('needs seo.edit for SEO overrides', async () => {
    expect(await duplicateDocumentAction('seo-1', 'seoOverride')).toEqual({ ok: false, error: 'Bu işlem için yetkiniz yok.' });
  });

  it('rejects other types', async () => {
    expect((await duplicateDocumentAction('aiWork-1', 'adminUser')).ok).toBe(false);
  });
});
