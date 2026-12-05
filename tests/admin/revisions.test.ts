import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { makeClient } from './sanityMock';

let sanity = makeClient();
const logActivity = vi.fn();

vi.mock('@/lib/admin/client', () => ({ adminClient: () => sanity.client }));
vi.mock('@/lib/admin/activity', () => ({
  logActivity: (...args: unknown[]) => logActivity(...args),
  SYSTEM_ACTOR: { id: 'system', name: 'Zamanlayıcı' },
}));
vi.mock('@/lib/admin/snapshots', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/admin/snapshots')>();
  return { ...real, recordSnapshot: vi.fn(async () => {}) };
});
vi.mock('next/server', () => ({ after: (fn: () => unknown) => void fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

import {
  HISTORY_ERROR,
  listRevisions,
  mergeRevisions,
  parseTransactions,
  resetTokenUserCache,
  restoreRevision,
} from '@/lib/admin/revisions';

const editor = { id: 'admin.user.22222222-2222-4333-8444-555555555555', name: 'Can', role: 'editor' as const };

const fetchMock = vi.fn();

beforeEach(() => {
  sanity = makeClient();
  vi.clearAllMocks();
  resetTokenUserCache();
  process.env.SANITY_API_WRITE_TOKEN = 'test-token';
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const ndjson = [
  JSON.stringify({ id: 'tx3', timestamp: '2026-12-03T10:00:00Z', author: 'robot-1', documentIDs: ['aiWork-1', 'drafts.aiWork-1'] }),
  'not json',
  JSON.stringify({ id: 'tx2', timestamp: '2026-12-02T10:00:00Z', author: 'p-studio', documentIDs: ['drafts.aiWork-1'] }),
  '',
  JSON.stringify({ id: 'tx1', timestamp: '2026-12-01T10:00:00Z', author: 'p-studio', documentIDs: ['other-doc'] }),
].join('\n');

describe('parseTransactions', () => {
  it('parses NDJSON line by line, skips bad lines and foreign docs, maps source and target', () => {
    expect(parseTransactions(ndjson, 'aiWork-1', 'robot-1')).toEqual([
      { kind: 'history', rev: 'tx3', at: '2026-12-03T10:00:00Z', source: 'Panel', target: 'Yayın', docId: 'aiWork-1' },
      { kind: 'history', rev: 'tx2', at: '2026-12-02T10:00:00Z', source: 'Studio', target: 'Taslak', docId: 'drafts.aiWork-1' },
    ]);
  });

  it('marks everything Studio when the token user is unknown', () => {
    expect(parseTransactions(ndjson, 'aiWork-1', null).every((r) => r.source === 'Studio')).toBe(true);
  });
});

describe('mergeRevisions', () => {
  it('sorts history and snapshots newest first', () => {
    const merged = mergeRevisions(
      [{ kind: 'history', rev: 'a', at: '2026-12-01T00:00:00Z', source: 'Studio', target: 'Taslak', docId: 'drafts.x' }],
      [{ kind: 'snapshot', at: '2026-12-02T00:00:00Z', by: { id: 'u', name: 'U' }, index: 0, key: 'k' }],
    );
    expect(merged.map((m) => m.kind)).toEqual(['snapshot', 'history']);
  });
});

const snapsDoc = {
  _id: 'admin.snaps.aiWork-1',
  docId: 'aiWork-1',
  docType: 'aiWork',
  items: [{ _key: 'k1', at: '2026-12-04T00:00:00Z', by: { id: 'u', name: 'Ayşe' }, data: '{}', refIds: [], assetRefs: [] }],
};

describe('listRevisions', () => {
  it('calls the History API with the token, excludeContent and both ids; merges snapshots', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.endsWith('/users/me')) return new Response(JSON.stringify({ id: 'robot-1' }), { status: 200 });
      return new Response(ndjson, { status: 200 });
    });
    sanity.client.fetch.mockResolvedValue(snapsDoc);
    const r = await listRevisions('aiWork-1');
    const historyCall = fetchMock.mock.calls.find((c) => String(c[0]).includes('/data/history/'));
    expect(historyCall).toBeDefined();
    const url = String(historyCall![0]);
    expect(url).toContain('https://test-project.api.sanity.io/v2025-01-01/data/history/test/transactions/aiWork-1,drafts.aiWork-1?');
    expect(url).toContain('excludeContent=true');
    expect(url).toContain('reverse=true');
    expect(url).toContain('limit=100');
    expect(historyCall![1]).toMatchObject({ headers: { Authorization: 'Bearer test-token' }, cache: 'no-store' });
    expect(r.historyError).toBeUndefined();
    expect(r.history).toHaveLength(2);
    expect(r.history[0].source).toBe('Panel');
    expect(r.snapshots).toEqual([{ kind: 'snapshot', at: '2026-12-04T00:00:00Z', by: { id: 'u', name: 'Ayşe' }, index: 0, key: 'k1' }]);
    expect(r.items[0].kind).toBe('snapshot');
  });

  it('falls back to snapshots only with a message when the History API fails', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.endsWith('/users/me')) return new Response('{}', { status: 401 });
      return new Response('forbidden', { status: 403 });
    });
    sanity.client.fetch.mockResolvedValue(snapsDoc);
    const r = await listRevisions('aiWork-1');
    expect(r.history).toEqual([]);
    expect(r.historyError).toBe(HISTORY_ERROR);
    expect(r.snapshots).toHaveLength(1);
  });

  it('also falls back on a network error / timeout', async () => {
    fetchMock.mockRejectedValue(new DOMException('timeout', 'TimeoutError'));
    sanity.client.fetch.mockResolvedValue(null);
    const r = await listRevisions('aiWork-1');
    expect(r.historyError).toBe(HISTORY_ERROR);
    expect(r.items).toEqual([]);
  });

  it('rejects private and draft ids', async () => {
    await expect(listRevisions('admin.trash.x')).rejects.toThrow('Geçersiz belge kimliği');
    await expect(listRevisions('drafts.aiWork-1')).rejects.toThrow('Geçersiz belge kimliği');
  });
});

describe('restoreRevision', () => {
  const current = { _id: 'aiWork-1', _type: 'aiWork', _rev: 'r9', title: 'Yeni', brand: 'Nike', orderRank: '0|z', slug: { current: 'nike-yeni' }, year: 2026 };
  const revision = {
    _id: 'aiWork-1',
    _type: 'aiWork',
    _rev: 'tx2',
    title: 'Eski',
    brand: 'Nike',
    orderRank: '0|a',
    slug: { current: 'nike-eski' },
    artist: { _ref: 'artist-gone' },
    images: [{ _key: 'a', _type: 'image', asset: { _ref: 'image-ok-1x1-jpg' } }],
  };

  function routeSanity(slugTaken: boolean) {
    sanity.client.fetch.mockImplementation(async (query: string, params: Record<string, unknown> = {}) => {
      if (query.startsWith('{"published"')) {
        // restoreRevision reads full docs; saveDraftFields reads published + draft {_id,_type}
        return { published: current, draft: null };
      }
      if (query.startsWith('*[_id in $ids]._id')) return (params.ids as string[]).filter((i) => i !== 'artist-gone');
      if (query.includes('slug.current == $slug')) return slugTaken ? 1 : 0;
      throw new Error(`unexpected query: ${query}`);
    });
  }

  it('writes the draft only: no orderRank, strips missing refs, nulls removed keys, keeps a taken slug', async () => {
    routeSanity(true);
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ documents: [revision] }), { status: 200 }));
    const r = await restoreRevision('aiWork-1', 'aiWork', { kind: 'history', docId: 'aiWork-1', rev: 'tx2' }, editor);

    expect(String(fetchMock.mock.calls[0][0])).toContain('/data/history/test/documents/aiWork-1?revision=tx2');
    expect(r.warnings).toEqual(['1 referans artık yok, çıkarıldı.', 'Adres başka bir içerikte kullanılıyor; mevcut adres korundu.']);

    expect(sanity.transactions).toHaveLength(1);
    const ops = sanity.transactions[0].ops;
    expect(ops[0][0]).toBe('createIfNotExists');
    expect((ops[0][1] as { _id: string })._id).toBe('drafts.aiWork-1');
    const patch = ops[1];
    expect(patch[0]).toBe('patch');
    expect(patch[1]).toBe('drafts.aiWork-1');
    const patchOps = patch[2] as [string, unknown][];
    const set = patchOps.find((o) => o[0] === 'set')![1] as Record<string, unknown>;
    const unset = patchOps.find((o) => o[0] === 'unset')![1] as string[];
    expect(set.title).toBe('Eski');
    expect(set.orderRank).toBeUndefined();
    expect(set.artist).toBeUndefined();
    expect(set.slug).toEqual({ current: 'nike-yeni' });
    expect(unset).toEqual(['year']);
    // never publishes: nothing touches the published id
    expect(ops.some((o) => o[1] === 'aiWork-1')).toBe(false);
    expect(logActivity).toHaveBeenCalledWith(editor, expect.objectContaining({ action: 'revision_restore', targetId: 'aiWork-1' }));
  });

  it('restores from a panel snapshot by key', async () => {
    routeSanity(false);
    sanity.client.fetch.mockImplementationOnce(async () => ({ published: current, draft: null }));
    sanity.client.fetch.mockImplementationOnce(async () => ({
      ...snapsDoc,
      items: [{ ...snapsDoc.items[0], _key: 'other' }, { ...snapsDoc.items[0], _key: 'k1', data: JSON.stringify({ ...revision, artist: undefined }) }],
    }));
    const r = await restoreRevision('aiWork-1', 'aiWork', { kind: 'snapshot', index: 0, key: 'k1' }, editor);
    expect(r.warnings).toEqual([]);
    const set = (sanity.transactions[0].ops[1][2] as [string, unknown][]).find((o) => o[0] === 'set')![1] as Record<string, unknown>;
    expect(set.slug).toEqual({ current: 'nike-eski' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses a revision of another document, a wrong type and unknown types', async () => {
    routeSanity(false);
    await expect(
      restoreRevision('aiWork-1', 'aiWork', { kind: 'history', docId: 'aiWork-2', rev: 'tx2' }, editor),
    ).rejects.toThrow('Sürüm bu belgeye ait değil.');
    await expect(restoreRevision('aiWork-1', 'adminUser', { kind: 'snapshot', index: 0 }, editor)).rejects.toThrow();
    await expect(restoreRevision('aiWork-1', 'photographer', { kind: 'snapshot', index: 0 }, editor)).rejects.toThrow(
      'Belge türü uyuşmuyor',
    );
    expect(sanity.transactions).toHaveLength(0);
  });

  it('reports a History API failure instead of writing', async () => {
    routeSanity(false);
    fetchMock.mockResolvedValue(new Response('nope', { status: 500 }));
    await expect(
      restoreRevision('aiWork-1', 'aiWork', { kind: 'history', docId: 'drafts.aiWork-1', rev: 'tx2' }, editor),
    ).rejects.toThrow(HISTORY_ERROR);
    expect(sanity.transactions).toHaveLength(0);
  });
});
