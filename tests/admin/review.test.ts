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
vi.mock('@/lib/admin/snapshots', () => ({ recordSnapshot: vi.fn(async () => {}) }));
vi.mock('next/server', () => ({ after: (fn: () => unknown) => void fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/admin/auth', () => ({
  requireAdmin: vi.fn(async () => user()),
  assertCan: (u: { role: AdminRole }, cap: Capability) => {
    if (!can(u.role, cap)) throw new Error('Bu işlem için yetkiniz yok.');
  },
}));

import { dismissReviewAction, requestReviewAction } from '@/app/admin/_lib/editorActions';
import { discardDraft, publishDocument } from '@/lib/admin/docs';
import { countReview, filterRows, type ListRow } from '@/lib/admin/lists.shared';
import {
  clearReview,
  getPendingReviewMap,
  getReview,
  listPendingReviews,
  NOTHING_TO_REVIEW_MESSAGE,
  purgeStaleReviews,
  requestReview,
} from '@/lib/admin/review';
import {
  isReviewDocType,
  REVIEW_NOTE_MAX,
  reviewDocId,
  sanitizeReviewNote,
  toReviewRequest,
} from '@/lib/admin/review.shared';

const actor = { id: 'admin.user.a', name: 'Ayşe' };
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  sanity = makeClient();
  role = 'author';
  vi.clearAllMocks();
});

describe('review helpers', () => {
  it('uses the private admin.review namespace', () => {
    expect(reviewDocId('aiWork-1')).toBe('admin.review.aiWork-1');
  });

  it('knows the reviewable types', () => {
    expect(isReviewDocType('aiWork')).toBe(true);
    expect(isReviewDocType('photographer')).toBe(true);
    expect(isReviewDocType('adminUser')).toBe(false);
    expect(isReviewDocType(undefined)).toBe(false);
  });

  it('sanitizes the note', () => {
    expect(sanitizeReviewNote('  Kapak değişti \u0007 ')).toBe('Kapak değişti');
    expect(sanitizeReviewNote('satır 1\nsatır 2')).toBe('satır 1\nsatır 2');
    expect(sanitizeReviewNote('   ')).toBeUndefined();
    expect(sanitizeReviewNote(42)).toBeUndefined();
    expect(sanitizeReviewNote('x'.repeat(REVIEW_NOTE_MAX + 50))).toHaveLength(REVIEW_NOTE_MAX);
  });

  it('normalizes stored rows', () => {
    expect(toReviewRequest(null)).toBeNull();
    expect(toReviewRequest({ docId: 'a', at: 't' })).toBeNull();
    expect(toReviewRequest({ docId: 'a', at: 't', by: 'u', name: ' ', docType: 'aiWork' })).toEqual({
      docId: 'a',
      docType: 'aiWork',
      by: 'u',
      name: 'Bir yazar',
      note: undefined,
      at: 't',
      label: undefined,
    });
  });
});

describe('requestReview', () => {
  it('refuses when there is no draft', async () => {
    sanity.client.fetch.mockResolvedValueOnce({ draft: null, published: { _type: 'aiWork' } });
    await expect(requestReview('aiWork-1', 'aiWork', actor)).rejects.toThrow(NOTHING_TO_REVIEW_MESSAGE);
    expect(sanity.transactions).toHaveLength(0);
  });

  it('refuses a type mismatch and unknown types', async () => {
    sanity.client.fetch.mockResolvedValueOnce({ draft: { _id: 'drafts.x', _type: 'photographer' }, published: null });
    await expect(requestReview('aiWork-1', 'aiWork', actor)).rejects.toThrow('Belge türü uyuşmuyor');
    await expect(requestReview('aiWork-1', 'homeV2PageCopy', actor)).rejects.toThrow();
  });

  it('stores the request and logs review_request', async () => {
    sanity.client.fetch.mockResolvedValueOnce({
      draft: { _id: 'drafts.aiWork-1', _type: 'aiWork', _createdAt: '2026-12-05T10:00:00Z', brand: 'Nike', title: 'Air' },
      published: null,
    });
    const req = await requestReview('aiWork-1', 'aiWork', actor, '  Lütfen kapağa bakın ');
    expect(req).toMatchObject({ docId: 'aiWork-1', docType: 'aiWork', by: actor.id, name: 'Ayşe', note: 'Lütfen kapağa bakın' });
    const [op, doc] = sanity.transactions[0].ops[0] as [string, Record<string, unknown>];
    expect(op).toBe('createOrReplace');
    expect(doc._id).toBe('admin.review.aiWork-1');
    expect(doc._type).toBe('adminReview');
    // Ties the request to this draft (reviewIsLive).
    expect(doc.draftCreatedAt).toBe('2026-12-05T10:00:00Z');
    expect(logActivity).toHaveBeenCalledWith(actor, expect.objectContaining({ action: 'review_request', targetId: 'aiWork-1' }));
  });

  it('rejects private ids before any read', async () => {
    await expect(requestReview('admin.review.x', 'aiWork', actor)).rejects.toThrow();
    expect(sanity.client.fetch).not.toHaveBeenCalled();
  });
});

describe('clearing a request', () => {
  it('clearReview deletes an existing request only', async () => {
    sanity.client.fetch.mockResolvedValueOnce(1);
    expect(await clearReview('aiWork-1')).toBe(true);
    expect(sanity.transactions[0].ops).toEqual([['delete', 'admin.review.aiWork-1']]);

    sanity.client.fetch.mockResolvedValueOnce(0);
    expect(await clearReview('aiWork-2')).toBe(false);
    expect(sanity.transactions).toHaveLength(1);
  });

  it('publishDocument clears the pending request', async () => {
    sanity.client.fetch.mockImplementation(async (query: string) => {
      if (query.startsWith('count(')) return 1;
      return { published: null, draft: { _id: 'drafts.aiWork-1', _type: 'aiWork', _rev: 'r1', brand: 'Nike' } };
    });
    sanity.client.getDocument.mockImplementation(async (id: string) =>
      id.startsWith('drafts.') ? { _id: id, _type: 'aiWork', _rev: 'r1', brand: 'Nike' } : null,
    );
    await publishDocument('aiWork-1', 'aiWork', actor);
    await flush();
    const deletes = sanity.transactions.flatMap((t) => t.ops).filter((o) => o[0] === 'delete');
    expect(deletes).toContainEqual(['delete', 'admin.review.aiWork-1']);
  });

  it('discardDraft clears the pending request', async () => {
    const del = vi.fn(async () => ({}));
    (sanity.client as unknown as { delete: typeof del }).delete = del;
    sanity.client.fetch.mockImplementation(async (query: string) => {
      if (query.startsWith('count(')) return 1;
      return { published: { _id: 'aiWork-1', _type: 'aiWork' }, draft: { _id: 'drafts.aiWork-1', _type: 'aiWork' } };
    });
    sanity.client.getDocument.mockImplementation(async (id: string) => ({ _id: id, _type: 'aiWork' }));
    await discardDraft('aiWork-1', 'aiWork');
    await flush();
    expect(del).toHaveBeenCalledWith('drafts.aiWork-1');
    const deletes = sanity.transactions.flatMap((t) => t.ops).filter((o) => o[0] === 'delete');
    expect(deletes).toContainEqual(['delete', 'admin.review.aiWork-1']);
  });
});

describe('pending lists', () => {
  it('skips requests whose document is gone and links to the editor', async () => {
    sanity.client.fetch.mockResolvedValueOnce([
      { docId: 'aiWork-1', docType: 'aiWork', by: 'u', name: 'Ayşe', at: '2026-12-05T10:00:00Z', label: 'Nike', draftCreatedAt: 'd1', currentDraftCreatedAt: 'd1' },
      { docId: 'aiWork-2', docType: 'aiWork', by: 'u', name: 'Ayşe', at: '2026-12-05T09:00:00Z', currentDraftCreatedAt: null },
      // Published in Studio, then a new draft started: not the draft the request was made on.
      { docId: 'aiWork-3', docType: 'aiWork', by: 'u', name: 'Ayşe', at: '2026-12-05T08:00:00Z', draftCreatedAt: 'd1', currentDraftCreatedAt: 'd2' },
      // Stored before draftCreatedAt existed: a draft is enough.
      { docId: 'aiWork-4', docType: 'aiWork', by: 'u', name: 'Ayşe', at: '2026-12-05T07:00:00Z', currentDraftCreatedAt: 'd9' },
    ]);
    const rows = await listPendingReviews(10);
    // Only a request whose draft still exists counts (published elsewhere / trashed → skipped).
    const query = String(sanity.client.fetch.mock.calls[0][0]);
    expect(query).toContain('"currentDraftCreatedAt": *[_id == "drafts." + ^.docId][0]._createdAt');
    expect(rows.map((r) => r.docId)).toEqual(['aiWork-1', 'aiWork-4']);
    expect(rows[0].href).toContain('aiWork-1');
    expect(rows[0].typeLabel).toBeTruthy();
  });

  it('maps requests by document id', async () => {
    expect((await getPendingReviewMap([])).size).toBe(0);
    sanity.client.fetch.mockResolvedValueOnce([
      { docId: 'aiWork-1', docType: 'aiWork', by: 'u', name: 'Ayşe', at: 't', currentDraftCreatedAt: 'd1' },
      { docId: 'aiWork-3', docType: 'aiWork', by: 'u', name: 'Ayşe', at: 't', currentDraftCreatedAt: null },
    ]);
    const map = await getPendingReviewMap(['aiWork-1', 'aiWork-2', 'aiWork-3']);
    expect(map.get('aiWork-1')?.name).toBe('Ayşe');
    expect(map.has('aiWork-2')).toBe(false);
    expect(map.has('aiWork-3')).toBe(false);
  });

  it('getReview hides a request whose draft is gone or replaced', async () => {
    sanity.client.fetch.mockResolvedValueOnce({ docId: 'aiWork-1', docType: 'aiWork', by: 'u', name: 'Ayşe', at: 't', draftCreatedAt: 'd1', currentDraftCreatedAt: 'd1' });
    expect((await getReview('aiWork-1'))?.name).toBe('Ayşe');
    sanity.client.fetch.mockResolvedValueOnce({ docId: 'aiWork-1', docType: 'aiWork', by: 'u', name: 'Ayşe', at: 't', currentDraftCreatedAt: null });
    expect(await getReview('aiWork-1')).toBeNull();
    sanity.client.fetch.mockResolvedValueOnce({ docId: 'aiWork-1', docType: 'aiWork', by: 'u', name: 'Ayşe', at: 't', draftCreatedAt: 'd1', currentDraftCreatedAt: 'd2' });
    expect(await getReview('aiWork-1')).toBeNull();
    sanity.client.fetch.mockResolvedValueOnce(null);
    expect(await getReview('aiWork-1')).toBeNull();
  });

  it('purgeStaleReviews deletes only lapsed requests', async () => {
    sanity.client.fetch.mockResolvedValueOnce([
      { _id: 'admin.review.a', draftCreatedAt: 'd1', currentDraftCreatedAt: 'd1' },
      { _id: 'admin.review.b', currentDraftCreatedAt: null },
      { _id: 'admin.review.c', draftCreatedAt: 'd1', currentDraftCreatedAt: 'd2' },
    ]);
    expect(await purgeStaleReviews()).toBe(2);
    expect(sanity.transactions[0].ops).toEqual([
      ['delete', 'admin.review.b'],
      ['delete', 'admin.review.c'],
    ]);
  });

  it('the list filter keeps rows with an open request', () => {
    const rows: ListRow[] = [
      { id: 'a', type: 'aiWork', label: 'A', status: 'draft', review: { name: 'Ayşe', at: 't' } },
      { id: 'b', type: 'aiWork', label: 'B', status: 'draft' },
    ];
    expect(filterRows(rows, { status: 'review', q: '' }).map((r) => r.id)).toEqual(['a']);
    expect(countReview(rows)).toBe(1);
  });
});

describe('review actions', () => {
  it('an author can send for review', async () => {
    sanity.client.fetch.mockResolvedValueOnce({ draft: { _id: 'drafts.aiWork-1', _type: 'aiWork', brand: 'Nike' }, published: null });
    const res = await requestReviewAction('aiWork-1', 'aiWork', 'not');
    expect(res.ok).toBe(true);
  });

  it('returns the Turkish error for a missing draft', async () => {
    sanity.client.fetch.mockResolvedValueOnce({ draft: null, published: null });
    expect(await requestReviewAction('aiWork-1', 'aiWork')).toEqual({ ok: false, error: NOTHING_TO_REVIEW_MESSAGE });
  });

  it('only roles that can publish may close a request', async () => {
    expect(await dismissReviewAction('aiWork-1', 'aiWork')).toEqual({ ok: false, error: 'Bu işlem için yetkiniz yok.' });
    role = 'editor';
    sanity.client.fetch.mockResolvedValueOnce(1);
    expect(await dismissReviewAction('aiWork-1', 'aiWork')).toEqual({ ok: true });
  });
});
