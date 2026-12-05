import { beforeEach, describe, expect, it, vi } from 'vitest';

import { can, type AdminRole, type Capability } from '@/lib/admin/permissions';

let role: AdminRole = 'editor';
const user = () => ({
  id: 'admin.user.11111111-2222-4333-8444-555555555555',
  name: 'Ayşe',
  email: null,
  role,
  isOwner: false,
  mustChangePassword: false,
});

const publishDocument = vi.fn(async () => {});
const unpublishDocument = vi.fn(async () => {});
const trashDocument = vi.fn(async () => ({ trashId: 'admin.trash.x' }));
const logActivity = vi.fn();
const aiWorkPublishProblems = vi.fn(async (id: string): Promise<string[]> => (id ? [] : []));

vi.mock('@/lib/admin/client', () => ({ adminClient: () => ({}) }));
vi.mock('@/lib/admin/auth', () => ({
  requireAdmin: vi.fn(async () => user()),
  assertCan: (u: { role: AdminRole }, cap: Capability) => {
    if (!can(u.role, cap)) throw new Error('Bu işlem için yetkiniz yok.');
  },
}));
vi.mock('@/lib/admin/docs', async () => {
  const actual = await vi.importActual<typeof import('@/lib/admin/docs')>('@/lib/admin/docs');
  return {
    ...actual,
    publishDocument: (...a: unknown[]) => (publishDocument as (...x: unknown[]) => unknown)(...a),
    unpublishDocument: (...a: unknown[]) => (unpublishDocument as (...x: unknown[]) => unknown)(...a),
    getDocWithDraft: vi.fn(async (id: string) => ({
      doc: { _id: id, _type: 'aiWork', brand: `Marka ${id}` },
      hasDraft: true,
      isPublished: false,
    })),
  };
});
vi.mock('@/lib/admin/trashCore', () => ({
  trashDocument: (...a: unknown[]) => (trashDocument as (...x: unknown[]) => unknown)(...a),
}));
vi.mock('@/lib/admin/activity', () => ({ logActivity: (...a: unknown[]) => logActivity(...a) }));
vi.mock('@/lib/admin/aiWorks', () => ({ aiWorkPublishProblems: (id: string) => aiWorkPublishProblems(id) }));
vi.mock('@/lib/admin/artistsAdmin', () => ({ artistPublishProblems: vi.fn(async () => []) }));
vi.mock('@/lib/admin/production', () => ({ productionPublishProblems: vi.fn(async () => []) }));
vi.mock('@/app/admin/(panel)/seo/data', () => ({ seoPublishProblems: vi.fn(async () => []) }));

import { bulkPublish, bulkTrash, bulkUnpublish } from '@/app/admin/(panel)/_bulk/actions';
import { countByStatus, filterRows, paginate, scheduleLabel, type ListRow } from '@/lib/admin/lists.shared';

const row = (over: Partial<ListRow> & { id: string }): ListRow => ({
  type: 'aiWork',
  label: over.id,
  status: 'published',
  ...over,
});

describe('filterRows', () => {
  const rows: ListRow[] = [
    row({ id: 'a', label: 'Işık Stüdyo', status: 'published' }),
    row({ id: 'b', label: 'Bravo', sub: 'Kış kampanyası', status: 'changed' }),
    row({ id: 'c', label: 'Charlie', slug: 'charlie-slug', status: 'draft' }),
    row({ id: 'd', label: 'Delta', status: 'published', scheduled: { runAt: '2026-12-24T06:00:00Z', action: 'unpublish' } }),
  ];
  it('splits tabs: published includes changed, draft only draft, scheduled needs a schedule', () => {
    expect(filterRows(rows, { status: 'all', q: '' }).map((r) => r.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(filterRows(rows, { status: 'published', q: '' }).map((r) => r.id)).toEqual(['a', 'b', 'd']);
    expect(filterRows(rows, { status: 'draft', q: '' }).map((r) => r.id)).toEqual(['c']);
    expect(filterRows(rows, { status: 'scheduled', q: '' }).map((r) => r.id)).toEqual(['d']);
    expect(filterRows(rows, { status: 'trash', q: '' })).toEqual([]);
  });
  it('searches label, sub and slug with Turkish case folding', () => {
    expect(filterRows(rows, { status: 'all', q: 'IŞIK' }).map((r) => r.id)).toEqual(['a']);
    expect(filterRows(rows, { status: 'all', q: 'kış' }).map((r) => r.id)).toEqual(['b']);
    expect(filterRows(rows, { status: 'all', q: 'charlie-s' }).map((r) => r.id)).toEqual(['c']);
    expect(filterRows(rows, { status: 'draft', q: 'bravo' })).toEqual([]);
  });
  it('countByStatus matches the tabs', () => {
    expect(countByStatus(rows)).toEqual({ all: 4, published: 3, draft: 1, scheduled: 1 });
  });
});

describe('paginate', () => {
  const items = Array.from({ length: 120 }, (_, i) => i);
  it('slices 50 per page and clamps the page', () => {
    expect(paginate(items, 1).rows).toHaveLength(50);
    expect(paginate(items, 3)).toMatchObject({ page: 3, pageCount: 3 });
    expect(paginate(items, 3).rows).toHaveLength(20);
    expect(paginate(items, 99).page).toBe(3);
    expect(paginate(items, 0).page).toBe(1);
    expect(paginate(items, Number.NaN).page).toBe(1);
    expect(paginate([], 5)).toEqual({ rows: [], page: 1, pageCount: 1 });
  });
});

describe('scheduleLabel', () => {
  it('formats in Istanbul time', () => {
    expect(scheduleLabel({ runAt: '2026-12-24T06:00:00Z', action: 'publish' })).toBe('Planlı · 24 Ara 09:00');
    expect(scheduleLabel({ runAt: '2026-12-24T06:00:00Z', action: 'unpublish' })).toMatch(/^Planlı kaldırma · /);
  });
});

const ID = 'aiWork-0001';
beforeEach(() => {
  role = 'editor';
  vi.clearAllMocks();
  aiWorkPublishProblems.mockImplementation(async () => []);
});

describe('bulk actions', () => {
  it('publishes each id and logs one summary entry', async () => {
    const res = await bulkPublish('aiWork', [ID, 'aiWork-0002', ID]);
    expect(res).toEqual({ ok: true, done: [ID, 'aiWork-0002'], failed: [] });
    expect(publishDocument).toHaveBeenCalledTimes(2);
    expect(logActivity).toHaveBeenCalledTimes(1);
    expect(logActivity.mock.calls[0][1]).toMatchObject({ action: 'bulk_publish', targetType: 'aiWork', detail: '2 öğe' });
  });

  it('skips and reports aiWork items with publish problems without failing the batch', async () => {
    aiWorkPublishProblems.mockImplementation(async (id: string) => (id === 'bad' ? ['Kapak görseli yok.', 'Marka yok.'] : []));
    const res = await bulkPublish('aiWork', [ID, 'bad']);
    expect(res.ok).toBe(false);
    expect(res.done).toEqual([ID]);
    expect(res.failed).toEqual([{ id: 'bad', label: 'Marka bad', error: 'Kapak görseli yok. Marka yok.' }]);
    expect(publishDocument).toHaveBeenCalledTimes(1);
  });

  it('collects per-item trash failures (e.g. referenced artist)', async () => {
    trashDocument.mockRejectedValueOnce(new Error('Bu sanatçı bir işte kullanılıyor.'));
    const res = await bulkTrash('photographer', ['artist-1', 'artist-2']);
    expect(res.done).toEqual(['artist-2']);
    expect(res.failed[0]).toMatchObject({ id: 'artist-1', error: 'Bu sanatçı bir işte kullanılıyor.' });
    expect(logActivity.mock.calls[0][1]).toMatchObject({ action: 'bulk_trash', detail: '1 öğe' });
  });

  it('unpublishes without a summary log (individual entries come from the helper)', async () => {
    const res = await bulkUnpublish('productionProject', [ID]);
    expect(res.ok).toBe(true);
    expect(unpublishDocument).toHaveBeenCalledTimes(1);
    expect(logActivity).not.toHaveBeenCalled();
  });

  it('rejects an author with no mutation calls', async () => {
    role = 'author';
    for (const res of [await bulkPublish('aiWork', [ID]), await bulkTrash('aiWork', [ID]), await bulkUnpublish('aiWork', [ID])]) {
      expect(res.ok).toBe(false);
      expect(res.done).toEqual([]);
      expect(res.failed[0].error).toBe('Bu işlem için yetkiniz yok.');
    }
    expect(publishDocument).not.toHaveBeenCalled();
    expect(unpublishDocument).not.toHaveBeenCalled();
    expect(trashDocument).not.toHaveBeenCalled();
    expect(logActivity).not.toHaveBeenCalled();
  });

  it('rejects private ids, unknown types and more than 100 ids', async () => {
    const priv = await bulkTrash('aiWork', [ID, 'admin.user.x']);
    expect(priv.ok).toBe(false);
    expect(priv.done).toEqual([]);
    expect(trashDocument).not.toHaveBeenCalled();

    const draftId = await bulkPublish('aiWork', ['drafts.aiWork-1']);
    expect(draftId.ok).toBe(false);

    const many = await bulkPublish(
      'aiWork',
      Array.from({ length: 101 }, (_, i) => `w-${i}`),
    );
    expect(many.failed[0].error).toMatch(/100/);
    expect(publishDocument).not.toHaveBeenCalled();

    const badType = await bulkPublish('adminUser' as never, [ID]);
    expect(badType.ok).toBe(false);
    expect(publishDocument).not.toHaveBeenCalled();
  });

  it('seoOverride publish also needs seo.edit (both held by editors)', async () => {
    const res = await bulkPublish('seoOverride', ['seo-1']);
    expect(res.ok).toBe(true);
    expect(publishDocument).toHaveBeenCalledWith('seo-1', 'seoOverride', expect.anything());
  });
});
