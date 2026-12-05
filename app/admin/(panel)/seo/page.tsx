import type { Metadata } from 'next';

import { requireCapability } from '@/lib/admin/auth';
import { getListData } from '@/lib/admin/lists';
import type { ListRow } from '@/lib/admin/lists.shared';

import { ListError } from '../_bulk/ListError';
import { SeoList } from './SeoList';

export const metadata: Metadata = { title: 'SEO' };

export default async function SeoIndex() {
  await requireCapability('seo.edit');
  let data: { rows: ListRow[]; trashCount: number };
  try {
    data = await getListData('seoOverride');
  } catch (e) {
    console.error('[admin/seo] list failed', e instanceof Error ? e.message : 'unknown');
    return <ListError index="08" title="SEO" href="/admin/seo" />;
  }
  return <SeoList initial={data.rows} trashCount={data.trashCount} />;
}
