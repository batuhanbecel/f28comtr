import type { Metadata } from 'next';

import { requireCapability } from '@/lib/admin/auth';
import { getListData } from '@/lib/admin/lists';
import type { ListRow } from '@/lib/admin/lists.shared';

import { ListError } from '../_bulk/ListError';
import { ProductionList } from './ProductionList';

export const metadata: Metadata = { title: 'Prodüksiyon' };

export default async function ProductionPage() {
  await requireCapability('content.edit');
  let data: { rows: ListRow[]; trashCount: number };
  try {
    data = await getListData('productionProject');
  } catch (e) {
    console.error('[admin/production] list failed', e instanceof Error ? e.message : 'unknown');
    return <ListError index="05" title="Prodüksiyon" href="/admin/production" />;
  }
  return <ProductionList initial={data.rows} trashCount={data.trashCount} />;
}
