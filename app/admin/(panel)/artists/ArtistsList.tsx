'use client';

import type { ListRow } from '@/lib/admin/lists.shared';
import { ARTIST_ROLE_STUDIO_LABELS, ARTIST_ROLES } from '@/lib/artistRoles';

import { ContentList } from '../_bulk/ContentList';
import { deleteArtist, setArtistOrder, unpublishArtist } from './actions';

export function ArtistsList({ initial, trashCount }: { initial: ListRow[]; trashCount: number }) {
  return (
    <ContentList
      type="photographer"
      initial={initial}
      trashCount={trashCount}
      header={{
        index: '04',
        title: 'Sanatçılar',
        intro:
          'Fotoğrafçı, retoucher ve AI sanatçıları. Sıra /portfolios sayfasındaki sıradır: Sırala moduna geçip sürükleyin ya da oklarla taşıyın.',
      }}
      newHref="/admin/artists/new"
      newLabel="Yeni ekle"
      createCap="content.create"
      searchLabel="Sanatçılarda ara"
      searchPlaceholder="İsim ya da slug ara"
      sortLabel="Sanatçılar"
      empty={{
        title: 'Henüz sanatçı yok',
        body: 'Sanatçı ekleyin; kapak görseli ve slug ile yayınlanınca portfolyolar sayfasında görünür.',
        action: 'Yeni ekle',
      }}
      filter={{
        label: 'Görev filtresi',
        options: ARTIST_ROLES.map((r) => ({
          value: r,
          label: ARTIST_ROLE_STUDIO_LABELS[r],
        })),
        match: (row, value) => Boolean(row.roles?.includes(value)),
      }}
      reorder={setArtistOrder}
      unpublish={unpublishArtist}
      trash={deleteArtist}
    />
  );
}
