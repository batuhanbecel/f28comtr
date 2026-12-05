'use client';

import type { ListRow } from '@/lib/admin/lists.shared';

import { ContentList } from '../_bulk/ContentList';
import { deleteProduction, setProductionOrder, unpublishProduction } from './actions';

export function ProductionList({ initial, trashCount }: { initial: ListRow[]; trashCount: number }) {
  return (
    <ContentList
      type="productionProject"
      initial={initial}
      trashCount={trashCount}
      header={{
        index: '05',
        title: 'Prodüksiyon',
        intro:
          'Sıra /production sayfasındaki sıradır: Sırala moduna geçip sürükleyin ya da oklarla taşıyın, değişiklik hemen yayına girer.',
      }}
      newHref="/admin/production/new"
      newLabel="Yeni ekle"
      createCap="content.create"
      searchLabel="Projelerde ara"
      searchPlaceholder="Marka, başlık ya da slug ara"
      sortLabel="Prodüksiyon projeleri"
      empty={{
        title: 'Henüz prodüksiyon projesi yok',
        body: 'Marka, başlık ve görselleri girip Yayınla’ya basın — /production sayfasında görünür.',
        action: 'Yeni ekle',
      }}
      reorder={setProductionOrder}
      unpublish={unpublishProduction}
      trash={deleteProduction}
    />
  );
}
