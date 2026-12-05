'use client';

import { AI_WORK_CATEGORIES } from '@/lib/admin/aiWork.shared';
import type { ListRow } from '@/lib/admin/lists.shared';

import { ContentList } from '../_bulk/ContentList';
import { deleteAiWork, setAiWorkOrder, unpublishAiWork } from './actions';

const CATEGORY_LABEL: Record<string, string> = {
  fullAi: 'Full AI',
  hybrid: 'Hibrit',
};

export function AiWorksList({ initial, trashCount }: { initial: ListRow[]; trashCount: number }) {
  return (
    <ContentList
      type="aiWork"
      initial={initial}
      trashCount={trashCount}
      header={{
        index: '02',
        title: 'AI çalışmalar',
        intro: 'Sıra sitedeki sıradır: Sırala moduna geçip sürükleyin ya da oklarla taşıyın, değişiklik hemen yayına girer.',
      }}
      newHref="/admin/ai-works/new"
      newLabel="Yeni ekle"
      createCap="content.create"
      searchLabel="AI çalışmalarda ara"
      searchPlaceholder="Marka, başlık ya da slug ara"
      sortLabel="AI çalışmalar"
      empty={{
        title: 'Henüz AI çalışma yok',
        body: 'Yeni bir iş açın, görselleri sürükleyip bırakın ve Yayınla’ya basın — /ai-powered sayfasında görünür.',
        action: 'Yeni ekle',
      }}
      allowGrid
      filter={{
        label: 'Tür filtresi',
        options: AI_WORK_CATEGORIES.map((c) => ({
          value: c.value,
          label: CATEGORY_LABEL[c.value] ?? c.value,
        })),
        match: (row, value) => row.category === value,
      }}
      reorder={setAiWorkOrder}
      unpublish={unpublishAiWork}
      trash={deleteAiWork}
    />
  );
}
