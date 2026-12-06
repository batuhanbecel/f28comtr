// @vitest-environment node
import { createHash } from 'node:crypto';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { makeClient } from './sanityMock';

const mock = makeClient();
const create = vi.fn(async (doc: unknown) => doc);
const client = { ...mock.client, create };
vi.mock('@/lib/admin/client', () => ({ adminClient: () => client, hasWriteToken: () => true }));

const logActivity = vi.fn();
vi.mock('@/lib/admin/activity', () => ({
  logActivity: (...a: unknown[]) => logActivity(...a),
  SYSTEM_ACTOR: { id: 'system', name: 'Zamanlayıcı' },
}));

const isContentDocId = (id: unknown): id is string =>
  typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id) && !id.startsWith('drafts.') && !id.startsWith('admin.') && !id.includes('..');
vi.mock('@/lib/admin/docs', () => ({
  isContentDocId: (id: unknown) => isContentDocId(id),
  assertDocId: (id: unknown) => {
    if (!isContentDocId(id)) throw new Error('Geçersiz belge kimliği');
    return id;
  },
  toDraftId: (id: string) => `drafts.${id}`,
  docLabel: (d: { brand?: string; title?: string } | null) => [d?.brand, d?.title].filter(Boolean).join(' — ') || 'Belge',
}));

import {
  createShareLink,
  hashShareToken,
  listShareLinks,
  newShareToken,
  purgeShareLinks,
  resolveShareToken,
  revokeShareLink,
} from '@/lib/admin/share';
import {
  clampShareDays,
  isShareId,
  isSharePurgeable,
  isShareToken,
  isShareType,
  shareExpiry,
  sharePath,
  shareStatus,
  SHARE_ACTIVE_MAX,
  SHARE_DEFAULT_DAYS,
  toPublicShare,
  type ShareDoc,
} from '@/lib/admin/share.shared';
import {
  mapAiWorkPreview,
  mapPhotographerPreview,
  mapProductionPreview,
  previewImages,
  productionDescription,
} from '@/app/preview/[token]/mappers';

const NOW = new Date('2026-12-05T10:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;
const editor = { id: 'admin.user.e1', name: 'Editör', role: 'editor' as const };
const author = { id: 'admin.user.a1', name: 'Yazar', role: 'author' as const };
const SHARE_ID = 'admin.share.0f8fad5b-d9cb-469f-a165-70867728950e';
const TOKEN = 'A'.repeat(43);

const shareDoc = (over: Partial<ShareDoc> = {}): ShareDoc => ({
  _id: SHARE_ID,
  _type: 'adminShare',
  docId: 'work-1',
  docType: 'aiWork',
  tokenHash: hashShareToken(TOKEN),
  createdBy: { id: editor.id, name: editor.name },
  createdAt: NOW.toISOString(),
  expiresAt: new Date(NOW.getTime() + 7 * DAY).toISOString(),
  revoked: false,
  ...over,
});

beforeEach(() => {
  mock.client.fetch.mockReset();
  create.mockClear();
  logActivity.mockClear();
  mock.patches.length = 0;
  mock.transactions.length = 0;
});

/* ── Pure helpers ──────────────────────────────────────────────────────── */

describe('share.shared', () => {
  it('recognizes tokens, ids and types', () => {
    expect(isShareToken(newShareToken())).toBe(true);
    expect(isShareToken('short')).toBe(false);
    expect(isShareToken(`${'A'.repeat(42)}=`)).toBe(false);
    expect(isShareToken(`${'A'.repeat(42)}/`)).toBe(false);
    expect(isShareToken(null)).toBe(false);
    expect(isShareId(SHARE_ID)).toBe(true);
    expect(isShareId('admin.share.x')).toBe(false);
    expect(isShareId('admin.user.0f8fad5b-d9cb-469f-a165-70867728950e')).toBe(false);
    expect(isShareType('aiWork')).toBe(true);
    expect(isShareType('productionProject')).toBe(true);
    expect(isShareType('photographer')).toBe(true);
    expect(isShareType('seoOverride')).toBe(false);
  });

  it('clamps days to 1–30, defaulting to 7', () => {
    expect(clampShareDays(undefined)).toBe(SHARE_DEFAULT_DAYS);
    expect(clampShareDays('abc')).toBe(SHARE_DEFAULT_DAYS);
    expect(clampShareDays(0)).toBe(1);
    expect(clampShareDays(-5)).toBe(1);
    expect(clampShareDays(400)).toBe(30);
    expect(clampShareDays('14')).toBe(14);
    expect(clampShareDays(2.6)).toBe(3);
  });

  it('computes expiry and status', () => {
    expect(shareExpiry(NOW, 7)).toBe('2026-12-12T10:00:00.000Z');
    expect(shareExpiry(NOW, 999)).toBe(new Date(NOW.getTime() + 30 * DAY).toISOString());
    const t = NOW.getTime();
    expect(shareStatus({ expiresAt: '2026-12-06T00:00:00.000Z' }, t)).toBe('active');
    expect(shareStatus({ expiresAt: NOW.toISOString() }, t)).toBe('expired');
    expect(shareStatus({ expiresAt: 'nonsense' }, t)).toBe('expired');
    expect(shareStatus({ expiresAt: '2027-01-01T00:00:00.000Z', revoked: true }, t)).toBe('revoked');
  });

  it('never exposes the hash in the public shape', () => {
    const pub = toPublicShare(shareDoc(), NOW.getTime());
    expect(pub).not.toHaveProperty('tokenHash');
    expect(JSON.stringify(pub)).not.toContain(hashShareToken(TOKEN));
    expect(pub.status).toBe('active');
  });

  it('purges links 30 days after they stopped working', () => {
    const t = NOW.getTime();
    expect(isSharePurgeable({ expiresAt: new Date(t - 31 * DAY).toISOString() }, t)).toBe(true);
    expect(isSharePurgeable({ expiresAt: new Date(t - 29 * DAY).toISOString() }, t)).toBe(false);
    expect(isSharePurgeable({ expiresAt: new Date(t + DAY).toISOString(), revoked: true, revokedAt: new Date(t - 31 * DAY).toISOString() }, t)).toBe(true);
    expect(isSharePurgeable({ expiresAt: new Date(t + DAY).toISOString(), revoked: true, revokedAt: new Date(t - DAY).toISOString() }, t)).toBe(false);
    expect(isSharePurgeable({ expiresAt: undefined }, t)).toBe(true);
  });

  it('builds the public path', () => {
    expect(sharePath(TOKEN)).toBe(`/preview/${TOKEN}`);
  });
});

/* ── Tokens ────────────────────────────────────────────────────────────── */

describe('tokens', () => {
  it('are 32 random bytes in base64url and unique', () => {
    const a = newShareToken();
    const b = newShareToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(a, 'base64url')).toHaveLength(32);
    expect(a).not.toBe(b);
  });

  it('hash as SHA-256 hex', () => {
    expect(hashShareToken(TOKEN)).toBe(createHash('sha256').update(TOKEN).digest('hex'));
    expect(hashShareToken(TOKEN)).toMatch(/^[0-9a-f]{64}$/);
  });
});

/* ── createShareLink ───────────────────────────────────────────────────── */

describe('createShareLink', () => {
  const target = { published: { _id: 'work-1', _type: 'aiWork', brand: 'Marka', title: 'İş' }, draft: null };

  it('refuses roles without preview.share', async () => {
    await expect(createShareLink({ id: 'work-1', type: 'aiWork' }, 7, author, NOW)).rejects.toThrow('yetkiniz yok');
    expect(create).not.toHaveBeenCalled();
  });

  it('refuses private ids and unsupported types', async () => {
    await expect(createShareLink({ id: 'admin.user.x', type: 'aiWork' }, 7, editor, NOW)).rejects.toThrow('Geçersiz');
    await expect(createShareLink({ id: 'drafts.work-1', type: 'aiWork' }, 7, editor, NOW)).rejects.toThrow('Geçersiz');
    await expect(createShareLink({ id: 'seo-1', type: 'seoOverride' }, 7, editor, NOW)).rejects.toThrow('oluşturulamaz');
    expect(mock.client.fetch).not.toHaveBeenCalled();
  });

  it('refuses a missing document or a type mismatch', async () => {
    mock.client.fetch.mockResolvedValueOnce({ published: null, draft: null });
    await expect(createShareLink({ id: 'work-1', type: 'aiWork' }, 7, editor, NOW)).rejects.toThrow('bulunamadı');
    mock.client.fetch.mockResolvedValueOnce({ published: { _id: 'work-1', _type: 'photographer' }, draft: null });
    await expect(createShareLink({ id: 'work-1', type: 'aiWork' }, 7, editor, NOW)).rejects.toThrow('uyuşmuyor');
    expect(create).not.toHaveBeenCalled();
  });

  it(`refuses more than ${SHARE_ACTIVE_MAX} active links per document`, async () => {
    mock.client.fetch.mockResolvedValueOnce(target).mockResolvedValueOnce(SHARE_ACTIVE_MAX);
    await expect(createShareLink({ id: 'work-1', type: 'aiWork' }, 7, editor, NOW)).rejects.toThrow('en fazla');
    expect(create).not.toHaveBeenCalled();
  });

  it('stores only the hash and returns the token once', async () => {
    mock.client.fetch.mockResolvedValueOnce(target).mockResolvedValueOnce(0);
    const res = await createShareLink({ id: 'work-1', type: 'aiWork' }, 7, editor, NOW);

    expect(res.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(res.path).toBe(`/preview/${res.token}`);
    expect(create).toHaveBeenCalledTimes(1);
    const doc = create.mock.calls[0][0] as ShareDoc;
    expect(isShareId(doc._id)).toBe(true);
    expect(doc).toMatchObject({
      _type: 'adminShare',
      docId: 'work-1',
      docType: 'aiWork',
      createdBy: { id: editor.id, name: editor.name },
      createdAt: NOW.toISOString(),
      expiresAt: '2026-12-12T10:00:00.000Z',
      revoked: false,
    });
    expect(doc.tokenHash).toBe(hashShareToken(res.token));
    expect(JSON.stringify(doc)).not.toContain(res.token);
    expect(res.link).not.toHaveProperty('tokenHash');
    expect(res.link.status).toBe('active');

    expect(logActivity).toHaveBeenCalledTimes(1);
    const [actor, entry] = logActivity.mock.calls[0];
    expect(actor).toBe(editor);
    expect(entry).toMatchObject({ action: 'share_create', targetId: 'work-1', targetType: 'aiWork', label: 'Marka — İş' });
    expect(JSON.stringify(entry)).not.toContain(res.token);
  });

  it('clamps the expiry', async () => {
    mock.client.fetch.mockResolvedValueOnce(target).mockResolvedValueOnce(0);
    await createShareLink({ id: 'work-1', type: 'aiWork' }, 365, editor, NOW);
    expect((create.mock.calls[0][0] as ShareDoc).expiresAt).toBe(new Date(NOW.getTime() + 30 * DAY).toISOString());
  });
});

/* ── listShareLinks / revokeShareLink ──────────────────────────────────── */

describe('listShareLinks', () => {
  it('maps rows to the public shape and drops malformed rows', async () => {
    mock.client.fetch.mockResolvedValueOnce([
      shareDoc(),
      shareDoc({ _id: 'admin.share.bad' }),
      shareDoc({ _id: 'admin.share.1f8fad5b-d9cb-469f-a165-70867728950e', revoked: true }),
      shareDoc({ _id: 'admin.share.2f8fad5b-d9cb-469f-a165-70867728950e', docType: 'seoOverride' as never }),
    ]);
    const links = await listShareLinks('work-1', NOW);
    expect(links.map((l) => l.status)).toEqual(['active', 'revoked']);
    expect(links.every((l) => !('tokenHash' in l))).toBe(true);
    const [query, params] = mock.client.fetch.mock.calls[0];
    expect(query).not.toContain('tokenHash');
    expect(params).toMatchObject({ docId: 'work-1' });
  });

  it('rejects private ids', async () => {
    await expect(listShareLinks('admin.share.x')).rejects.toThrow('Geçersiz');
  });
});

describe('revokeShareLink', () => {
  it('marks the link revoked and logs it', async () => {
    mock.client.fetch.mockResolvedValueOnce(shareDoc());
    await revokeShareLink(SHARE_ID, editor, NOW);
    expect(mock.patches).toHaveLength(1);
    expect(mock.patches[0].id).toBe(SHARE_ID);
    expect(mock.patches[0].patch.ops).toEqual([
      ['set', { revoked: true, revokedAt: NOW.toISOString(), revokedBy: { id: editor.id, name: editor.name } }],
    ]);
    expect(mock.patches[0].patch.commit).toHaveBeenCalled();
    expect(logActivity.mock.calls[0][1]).toMatchObject({ action: 'share_revoke', targetId: 'work-1', targetType: 'aiWork' });
  });

  it('is a no-op for an already revoked link', async () => {
    mock.client.fetch.mockResolvedValueOnce(shareDoc({ revoked: true }));
    await revokeShareLink(SHARE_ID, editor, NOW);
    expect(mock.patches).toHaveLength(0);
    expect(logActivity).not.toHaveBeenCalled();
  });

  it('refuses bad ids, unknown links and authors', async () => {
    await expect(revokeShareLink('admin.user.x', editor)).rejects.toThrow('Geçersiz');
    mock.client.fetch.mockResolvedValueOnce(null);
    await expect(revokeShareLink(SHARE_ID, editor)).rejects.toThrow('bulunamadı');
    await expect(revokeShareLink(SHARE_ID, author)).rejects.toThrow('yetkiniz yok');
  });
});

/* ── resolveShareToken ─────────────────────────────────────────────────── */

describe('resolveShareToken', () => {
  it('rejects malformed tokens without querying', async () => {
    for (const t of [undefined, '', 'abc', `${TOKEN}A`, `${'A'.repeat(42)}*`, 42]) {
      expect(await resolveShareToken(t, NOW)).toBeNull();
    }
    expect(mock.client.fetch).not.toHaveBeenCalled();
  });

  it('looks up by hash, never by the token itself', async () => {
    mock.client.fetch.mockResolvedValueOnce(shareDoc());
    const doc = await resolveShareToken(TOKEN, NOW);
    expect(doc?._id).toBe(SHARE_ID);
    const [query, params] = mock.client.fetch.mock.calls[0];
    expect(params).toEqual({ shareType: 'adminShare', hash: hashShareToken(TOKEN) });
    expect(JSON.stringify([query, params])).not.toContain(TOKEN);
  });

  it('returns null for unknown, revoked, expired or tampered links', async () => {
    mock.client.fetch.mockResolvedValueOnce(null);
    expect(await resolveShareToken(TOKEN, NOW)).toBeNull();

    mock.client.fetch.mockResolvedValueOnce(shareDoc({ revoked: true }));
    expect(await resolveShareToken(TOKEN, NOW)).toBeNull();

    mock.client.fetch.mockResolvedValueOnce(shareDoc({ expiresAt: NOW.toISOString() }));
    expect(await resolveShareToken(TOKEN, NOW)).toBeNull();

    mock.client.fetch.mockResolvedValueOnce(shareDoc({ expiresAt: 'never' }));
    expect(await resolveShareToken(TOKEN, NOW)).toBeNull();

    mock.client.fetch.mockResolvedValueOnce(shareDoc({ tokenHash: hashShareToken('B'.repeat(43)) }));
    expect(await resolveShareToken(TOKEN, NOW)).toBeNull();

    mock.client.fetch.mockResolvedValueOnce(shareDoc({ docId: 'admin.user.x' }));
    expect(await resolveShareToken(TOKEN, NOW)).toBeNull();

    mock.client.fetch.mockResolvedValueOnce(shareDoc({ docId: 'drafts.work-1' }));
    expect(await resolveShareToken(TOKEN, NOW)).toBeNull();

    mock.client.fetch.mockResolvedValueOnce(shareDoc({ docType: 'seoOverride' as never }));
    expect(await resolveShareToken(TOKEN, NOW)).toBeNull();

    mock.client.fetch.mockResolvedValueOnce(shareDoc({ _id: 'admin.user.0f8fad5b-d9cb-469f-a165-70867728950e' }));
    expect(await resolveShareToken(TOKEN, NOW)).toBeNull();
  });

  it('degrades to null when the lookup fails', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mock.client.fetch.mockRejectedValueOnce(new Error('network'));
    expect(await resolveShareToken(TOKEN, NOW)).toBeNull();
    expect(spy).toHaveBeenCalled();
    expect(JSON.stringify(spy.mock.calls)).not.toContain(TOKEN);
    spy.mockRestore();
  });
});

/* ── purgeShareLinks ───────────────────────────────────────────────────── */

describe('purgeShareLinks', () => {
  it('deletes only links dead for more than 30 days', async () => {
    const old = 'admin.share.3f8fad5b-d9cb-469f-a165-70867728950e';
    const oldRevoked = 'admin.share.4f8fad5b-d9cb-469f-a165-70867728950e';
    mock.client.fetch.mockResolvedValueOnce([
      { _id: SHARE_ID, expiresAt: new Date(NOW.getTime() + DAY).toISOString(), revoked: false },
      { _id: old, expiresAt: new Date(NOW.getTime() - 40 * DAY).toISOString(), revoked: false },
      { _id: oldRevoked, expiresAt: new Date(NOW.getTime() + DAY).toISOString(), revoked: true, revokedAt: new Date(NOW.getTime() - 31 * DAY).toISOString() },
      { _id: 'admin.user.x', expiresAt: '2000-01-01T00:00:00.000Z' },
    ]);
    expect(await purgeShareLinks(NOW)).toBe(2);
    expect(mock.transactions).toHaveLength(1);
    expect(mock.transactions[0].ops).toEqual([
      ['delete', old],
      ['delete', oldRevoked],
    ]);
  });

  it('does nothing when there is nothing to purge', async () => {
    mock.client.fetch.mockResolvedValueOnce([]);
    expect(await purgeShareLinks(NOW)).toBe(0);
    expect(mock.transactions).toHaveLength(0);
  });
});

/* ── Preview mappers ───────────────────────────────────────────────────── */

describe('preview mappers', () => {
  it('keeps only images with a src', () => {
    expect(previewImages([{ src: 'https://cdn.sanity.io/a.jpg', width: 100, height: 0 }, { src: '' }, null, { src: 'b', width: -1 }])).toEqual([
      { src: 'https://cdn.sanity.io/a.jpg', width: 100 },
      { src: 'b' },
    ]);
    expect(previewImages(null)).toEqual([]);
  });

  it('maps an aiWork draft like the public mapper', () => {
    const w = mapAiWorkPreview(
      {
        slug: null,
        brand: 'MARKA',
        title: 'Kampanya',
        description: ' Metin ',
        category: 'hybrid',
        images: [{ src: 'https://cdn.sanity.io/x.jpg', width: 1200, height: 800 }],
        imageAlt: '',
        year: 2026,
        tags: ['a', '', 3],
        instagramUrl: 'javascript:alert(1)',
        agency: '',
        credits: {
          photographers: [{ slug: 'ozan', fullName: 'OZAN ÇAKMAK' }, null],
          aiArtistProfiles: [{ slug: null, fullName: 'AYŞE YILMAZ' }],
          aiArtists: ['ayşe yılmaz', 'MEHMET'],
          retouchers: null,
        },
      },
      'legacykey',
    );
    expect(w).toMatchObject({
      slug: 'legacykey',
      brand: 'MARKA',
      title: 'Kampanya',
      description: 'Metin',
      category: 'hybrid',
      imageAlt: 'MARKA — Kampanya',
      year: 2026,
      tags: ['a'],
    });
    expect(w).not.toHaveProperty('instagramUrl');
    expect(w).not.toHaveProperty('agency');
    expect(w?.credits.photographers).toEqual([{ fullName: 'Ozan Çakmak', slug: 'ozan' }]);
    expect(w?.credits.aiArtists.map((p) => p.fullName)).toEqual(['Ayşe Yılmaz', 'Mehmet']);
    expect(w?.credits.retouchers).toEqual([]);
    expect(mapAiWorkPreview(null, 'x')).toBeNull();
  });

  it('keeps a draft without images renderable', () => {
    const w = mapAiWorkPreview({ brand: 'B', images: [] }, 'k');
    expect(w?.images).toEqual([]);
    expect(w?.category).toBe('fullAi');
    expect(mapAiWorkPreview({ instagramUrl: 'https://instagram.com/p/1' }, 'k')?.instagramUrl).toBe('https://instagram.com/p/1');
  });

  it('maps a production project with the language fallback', () => {
    const p = mapProductionPreview(
      { slug: 'proj', brand: 'Marka', title: 'Film', description: { en: 'English', tr: '' }, images: [], photographers: [{ fullName: 'ALİ VELİ' }] },
      'id-1',
    );
    expect(p).toMatchObject({ slug: 'proj', imageAlt: 'Marka — Film', description: { en: 'English' } });
    expect(p && productionDescription(p, 'tr')).toBe('English');
    expect(p?.photographers).toEqual([{ fullName: 'Ali Veli' }]);
    expect(mapProductionPreview({ title: 'X' }, 'id-2')?.slug).toBe('id-2');
  });

  it('maps a photographer with roles and portfolio images', () => {
    const a = mapPhotographerPreview(
      { slug: 'ozan', fullName: 'OZAN ÇAKMAK', roles: ['RETOUCHER', 'PHOTOGRAPHER'], preview: 'https://cdn.sanity.io/p.jpg', images: ['u1', null, ''] },
      'x',
    );
    expect(a).toEqual({
      slug: 'ozan',
      fullName: 'Ozan Çakmak',
      roles: ['PHOTOGRAPHER', 'RETOUCHER'],
      preview: 'https://cdn.sanity.io/p.jpg',
      images: ['u1'],
    });
    expect(mapPhotographerPreview({ roles: null }, 'x')).toMatchObject({ roles: ['PHOTOGRAPHER'], preview: '', images: [] });
  });
});
