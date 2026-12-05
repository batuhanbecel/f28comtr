import type { Metadata } from 'next';

import { requireCapability } from '@/lib/admin/auth';
import { getListData } from '@/lib/admin/lists';
import type { ListRow } from '@/lib/admin/lists.shared';

import { ListError } from '../_bulk/ListError';
import { ArtistsList } from './ArtistsList';

export const metadata: Metadata = { title: 'Sanatçılar' };

export default async function ArtistsPage() {
  await requireCapability('content.edit');
  let data: { rows: ListRow[]; trashCount: number };
  try {
    data = await getListData('photographer');
  } catch (e) {
    console.error('[admin/artists] list failed', e instanceof Error ? e.message : 'unknown');
    return <ListError index="04" title="Sanatçılar" href="/admin/artists" />;
  }
  return <ArtistsList initial={data.rows} trashCount={data.trashCount} />;
}
