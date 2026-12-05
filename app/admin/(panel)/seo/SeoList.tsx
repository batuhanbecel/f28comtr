'use client';

import Link from 'next/link';

import type { ListRow } from '@/lib/admin/lists.shared';

import { ContentList } from '../_bulk/ContentList';
import { deleteSeo, unpublishSeo } from './actions';
import { SEO_PAGE_KEYS } from './shared';

export function SeoList({ initial, trashCount }: { initial: ListRow[]; trashCount: number }) {
  const used = new Set(initial.map((r) => r.slug));
  const missing = SEO_PAGE_KEYS.filter((p) => !used.has(p.value));
  return (
    <ContentList
      type="seoOverride"
      initial={initial}
      trashCount={trashCount}
      header={{
        index: '08',
        title: 'SEO',
        intro:
          'Sayfa başına arama sonucu başlığı ve açıklaması (TR / EN). Tanımlanmayan sayfalar sitenin varsayılanını kullanır.',
      }}
      newHref="/admin/seo/new"
      newLabel="Yeni ekle"
      createCap="seo.edit"
      searchLabel="SEO kayıtlarında ara"
      searchPlaceholder="Sayfa ya da başlık ara"
      sortLabel="SEO düzenlemeleri"
      empty={{
        title: 'Henüz SEO düzenlemesi yok',
        body: 'Her sayfa için başlık ve açıklama ekleyerek arama sonuçlarındaki görünümü kontrol edin.',
        action: 'Yeni ekle',
      }}
      unpublish={unpublishSeo}
      trash={deleteSeo}
      after={
        missing.length > 0 && initial.length > 0 ? (
          <p className="a-hint" style={{ marginTop: '1.5rem' }}>
            Düzenlemesi olmayan sayfalar:{' '}
            {missing.map((p, i) => (
              <span key={p.value}>
                {i > 0 ? ', ' : ''}
                <Link className="a-link" href={`/admin/seo/new?pageKey=${p.value}`}>
                  {p.label}
                </Link>
              </span>
            ))}
          </p>
        ) : null
      }
    />
  );
}
