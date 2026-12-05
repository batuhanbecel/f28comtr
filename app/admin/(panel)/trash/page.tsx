import type { Metadata } from 'next';

import { requireCapability } from '@/lib/admin/auth';
import { listTrash, type TrashRow } from '@/lib/admin/trash';

import { PageHeader } from '../../_ui/PageHeader';
import { isTrashTab, type TrashTabValue } from './tabs';
import { TrashList, type TrashListRow } from './TrashList';
import './trash.css';

export const metadata: Metadata = { title: 'Çöp Kutusu' };

const DAY_MS = 86_400_000;

function remainingDays(purgeAfter: string, now: number): number {
  const t = Date.parse(purgeAfter);
  if (!Number.isFinite(t)) return 0;
  return Math.max(0, Math.ceil((t - now) / DAY_MS));
}

/** Counts per type and the rows of the current tab with the days left before the automatic purge. */
function buildRows(rows: TrashRow[], type: TrashTabValue): { counts: Record<string, number>; shown: TrashListRow[] } {
  const now = Date.now();
  const counts: Record<string, number> = { all: rows.length };
  for (const r of rows) counts[r.originalType] = (counts[r.originalType] ?? 0) + 1;
  const shown = rows
    .filter((r) => type === 'all' || r.originalType === type)
    .map((r) => ({ ...r, remaining: remainingDays(r.purgeAfter, now) }));
  return { counts, shown };
}

export default async function TrashPage({ searchParams }: { searchParams: Promise<{ type?: string | string[] }> }) {
  await requireCapability('trash.view');
  const sp = await searchParams;
  const raw = Array.isArray(sp.type) ? sp.type[0] : sp.type;
  const type: TrashTabValue = isTrashTab(raw) ? raw : 'all';

  let rows: TrashRow[] = [];
  let error: string | null = null;
  try {
    rows = await listTrash();
  } catch (e) {
    console.error('[admin/trash] list failed', e instanceof Error ? e.message : 'unknown');
    error = 'Sanity’ye ulaşılamadı ya da çöp kutusu okunamadı.';
  }

  const { counts, shown } = buildRows(rows, type);

  return (
    <div className="a-page">
      <PageHeader
        index="13"
        title="Çöp Kutusu"
        intro="Silinen içerikler 30 gün burada kalır, sonra otomatik silinir."
      />
      <TrashList key={type} rows={shown} counts={counts} type={type} total={rows.length} error={error} />
    </div>
  );
}
