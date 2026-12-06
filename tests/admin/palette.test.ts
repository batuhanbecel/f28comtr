// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { makeClient } from './sanityMock';

const sanity = makeClient();
vi.mock('@/lib/admin/client', () => ({ adminClient: () => sanity.client }));
const searchContent = vi.fn(async () => [{ id: 'aiWork-1', type: 'AI çalışma', label: 'Marka', href: '/admin/ai-works/aiWork-1' }]);
vi.mock('@/lib/admin/search', () => ({ searchContent: (...a: unknown[]) => (searchContent as (...x: unknown[]) => Promise<unknown>)(...a) }));

import { allowedSources, buildPaletteQuery, matchTerms, searchPalette, toHits } from '@/lib/admin/paletteSearch';
import { paletteGroupOf } from '@/lib/admin/paletteSearch.shared';

const user = (role: string, over: Record<string, unknown> = {}) =>
  ({ id: 'u', name: 'U', email: null, role, isOwner: role === 'owner', mustChangePassword: false, ...over }) as never;

beforeEach(() => {
  sanity.client.fetch.mockReset();
  searchContent.mockClear();
});

describe('allowedSources', () => {
  it('follows the capability matrix', () => {
    expect(allowedSources(user('author'))).toEqual(['media']);
    expect(allowedSources(user('editor'))).toEqual(['messages', 'media', 'seo']);
    expect(allowedSources(user('admin'))).toEqual(['messages', 'media', 'seo', 'users', 'redirects']);
    expect(allowedSources(user('owner'))).toEqual(['messages', 'media', 'seo', 'users', 'redirects']);
  });

  it('gives nothing while a temporary password is pending', () => {
    expect(allowedSources(user('admin', { mustChangePassword: true }))).toEqual([]);
  });
});

describe('buildPaletteQuery', () => {
  it('holds only the allowed sources', () => {
    const q = buildPaletteQuery(['media']);
    expect(q).toContain('"media"');
    expect(q).not.toContain('adminMessage');
    expect(q).not.toContain('adminUser');
  });

  it('keeps private-namespace sources scoped to their prefix', () => {
    const q = buildPaletteQuery(['messages', 'users']);
    expect(q).toContain('path("admin.msg.**")');
    expect(q).toContain('path("admin.user.**")');
    expect(q).not.toMatch(/hash|token/i);
  });
});

describe('matchTerms', () => {
  it('adds a prefix glob per word and strips quotes and globs', () => {
    expect(matchTerms('  foto  "çekim*" ')).toEqual(['foto*', 'çekim*']);
    expect(matchTerms('***')).toEqual([]);
  });
});

describe('toHits', () => {
  it('maps each source to a hit that opens its editor', () => {
    expect(toHits('messages', [{ _id: 'admin.msg.1', subject: 'Teklif', name: 'Ada', email: 'ada@x.com' }])[0]).toEqual({
      id: 'admin.msg.1',
      type: 'Mesajlar',
      label: 'Teklif',
      sub: 'Ada · ada@x.com',
      href: '/admin/messages/admin.msg.1',
    });
    const media = toHits('media', [{ _id: 'image-abc-10x10-jpg', originalFilename: 'kapak.jpg' }])[0];
    expect(media).toMatchObject({ label: 'kapak.jpg', sub: 'Alt metin yok', href: '/admin/media/image-abc-10x10-jpg' });
    expect(toHits('seo', [{ _id: 'drafts.seo-home', pageKey: 'home', title: 'Ana' }])[0]).toMatchObject({
      id: 'seo-home',
      href: '/admin/seo/seo-home',
    });
    expect(toHits('users', [{ _id: 'admin.user.1', name: 'Ece', email: 'e@x.com' }])[0]).toMatchObject({
      href: '/admin/users/admin.user.1',
    });
    expect(toHits('redirects', [{ _id: 'redirect-1', from: '/eski', to: '/yeni' }])[0]).toMatchObject({
      label: '/eski',
      sub: '→ /yeni',
      href: '/admin/redirects/redirect-1',
    });
  });

  it('keeps one SEO hit per override when a draft and its published copy both match', () => {
    const hits = toHits('seo', [
      { _id: 'drafts.seo-home', pageKey: 'home', title: 'Taslak' },
      { _id: 'seo-home', pageKey: 'home', title: 'Yayında' },
      { _id: 'drafts.seo-about', pageKey: 'about' },
    ]);
    expect(hits.map((h) => h.id)).toEqual(['seo-home', 'seo-about']);
    expect(hits[0].sub).toBe('Taslak');
    // Draft-only overrides are searchable (the SEO list shows them too).
    expect(buildPaletteQuery(['seo'])).not.toContain('drafts.**');
  });

  it('caps each group', () => {
    const rows = Array.from({ length: 20 }, (_, i) => ({ _id: `image-${i}-1x1-jpg` }));
    expect(toHits('media', rows)).toHaveLength(6);
  });

  it('puts each source in its own palette group', () => {
    expect(paletteGroupOf('Mesajlar')).toBe('Mesajlar');
    expect(paletteGroupOf('AI çalışma')).toBe('İçerik');
  });
});

describe('searchPalette', () => {
  it('queries only what an author may see', async () => {
    sanity.client.fetch.mockResolvedValueOnce({ media: [{ _id: 'image-a-1x1-jpg', originalFilename: 'a.jpg' }] });
    const hits = await searchPalette('kapak', user('author'));
    const [query, params] = sanity.client.fetch.mock.calls[0];
    expect(query).not.toContain('adminMessage');
    expect(query).not.toContain('adminUser');
    expect(params).toEqual({ p: ['kapak*'], n: 6 });
    expect(hits.map((h) => h.type)).toEqual(['AI çalışma', 'Görseller']);
  });

  it('skips short queries and pending-password users without fetching', async () => {
    expect(await searchPalette('a', user('admin'))).toEqual([]);
    expect(await searchPalette('kapak', user('admin', { mustChangePassword: true }))).toEqual([]);
    expect(sanity.client.fetch).not.toHaveBeenCalled();
    expect(searchContent).not.toHaveBeenCalled();
  });

  it('still returns content when the extra query fails', async () => {
    sanity.client.fetch.mockRejectedValueOnce(new Error('down'));
    const hits = await searchPalette('marka', user('admin'));
    expect(hits).toHaveLength(1);
  });
});
