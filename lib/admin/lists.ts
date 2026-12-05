import 'server-only';

import { listAiWorks } from '@/lib/admin/aiWorks';
import { listArtists } from '@/lib/admin/artistsAdmin';
import { listProductionProjects } from '@/lib/admin/production';
import { seoPageLabel } from '@/app/admin/(panel)/seo/shared';
import { listSeo } from '@/app/admin/(panel)/seo/data';
import { ARTIST_ROLE_STUDIO_LABELS, formatRoles } from '@/lib/artistRoles';
import { toNameCase } from '@/lib/displayCase';

import { getPendingScheduleMap, getTrashCounts } from './listStatus';
import type { ListRow, ListType } from './lists.shared';

export { getTrashCounts };

const CATEGORY_LABEL: Record<string, string> = {
  fullAi: 'Full AI',
  hybrid: 'Hibrit',
};

async function loadBase(type: ListType): Promise<ListRow[]> {
  switch (type) {
    case 'aiWork':
      return (await listAiWorks()).map((w) => ({
        id: w._id,
        type,
        label: w.brand || 'İsimsiz',
        sub: [w.title, CATEGORY_LABEL[w.category], w.year].filter(Boolean).join(' · ') || undefined,
        slug: w.slug || undefined,
        thumb: w.cover ?? undefined,
        status: w.status,
        updatedAt: w.updatedAt,
        orderRank: w.orderRank,
        category: w.category || undefined,
        imageCount: w.imageCount,
      }));
    case 'photographer':
      return (await listArtists()).map((a) => ({
        id: a._id,
        type,
        label: a.fullName ? toNameCase(a.fullName) : 'İsimsiz',
        sub: formatRoles(a.roles, ARTIST_ROLE_STUDIO_LABELS) || undefined,
        slug: a.slug || undefined,
        thumb: a.thumb ?? undefined,
        status: a.status,
        updatedAt: a.updatedAt,
        orderRank: a.orderRank,
        roles: a.roles,
        imageCount: a.imageCount,
      }));
    case 'productionProject':
      return (await listProductionProjects()).map((p) => ({
        id: p._id,
        type,
        label: p.brand || 'İsimsiz',
        sub: [p.title, p.year].filter(Boolean).join(' · ') || undefined,
        slug: p.slug || undefined,
        status: p.status,
        thumb: p.cover ?? undefined,
        updatedAt: p.updatedAt,
        orderRank: p.orderRank,
        imageCount: p.imageCount,
      }));
    case 'seoOverride':
      return (await listSeo()).map((s) => ({
        id: s._id,
        type,
        label: seoPageLabel(s.pageKey) || 'Sayfa seçilmedi',
        sub: [s.trTitle, s.enTitle].filter(Boolean).join('  /  ') || 'Başlık yok',
        slug: s.pageKey || undefined,
        status: s.status,
        updatedAt: s.updatedAt,
      }));
    default:
      return [];
  }
}

/** Existing module loader mapped to ListRow[], plus each row's pending schedule. */
export async function getListRows(type: ListType): Promise<ListRow[]> {
  const rows = await loadBase(type);
  if (rows.length === 0) return rows;
  const pending = await getPendingScheduleMap(rows.map((r) => r.id));
  return rows.map((r) => {
    const s = pending.get(r.id);
    return s ? { ...r, scheduled: { runAt: s.runAt, action: s.action } } : r;
  });
}

/** Rows plus the Çöp tab count for `type`. The trash count never fails the list. */
export async function getListData(type: ListType): Promise<{ rows: ListRow[]; trashCount: number }> {
  const [rows, trash] = await Promise.all([getListRows(type), getTrashCounts().catch(() => ({}) as Record<string, number>)]);
  return { rows, trashCount: trash[type] ?? 0 };
}
