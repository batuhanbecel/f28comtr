import type { Metadata } from 'next';
import Link from 'next/link';

import { requireAdmin } from '@/lib/admin/auth';

import { ButtonLink } from '../../_ui/Button';
import { EmptyState } from '../../_ui/EmptyState';
import { PageHeader } from '../../_ui/PageHeader';
import { StatusBadge } from '../../_ui/StatusBadge';
import { listSeo } from './data';
import { SEO_PAGE_KEYS, seoPageLabel } from './shared';

export const metadata: Metadata = { title: 'SEO' };

export default async function SeoIndex() {
  await requireAdmin();
  const items = await listSeo();
  const used = new Set(items.map((i) => i.pageKey));
  const missing = SEO_PAGE_KEYS.filter((p) => !used.has(p.value));
  return (
    <div className="a-page">
      <PageHeader
        index="08"
        title="SEO"
        intro="Sayfa başına arama sonucu başlığı ve açıklaması (TR / EN). Tanımlanmayan sayfalar sitenin varsayılanını kullanır."
        actions={
          <ButtonLink href="/admin/seo/new" icon="plus" variant="primary">
            Yeni SEO
          </ButtonLink>
        }
      />
      {items.length === 0 ? (
        <EmptyState
          title="Henüz SEO düzenlemesi yok"
          action={
            <ButtonLink href="/admin/seo/new" icon="plus" variant="primary">
              İlkini ekle
            </ButtonLink>
          }
        >
          Her sayfa için başlık ve açıklama ekleyerek arama sonuçlarındaki görünümü kontrol edin.
        </EmptyState>
      ) : (
        <ul className="a-rows" style={{ borderBottom: '1px solid var(--a-line)' }}>
          {items.map((item) => (
            <li key={item._id}>
              <Link href={`/admin/seo/${encodeURIComponent(item._id)}`} className="a-row" style={{ alignItems: 'center' }}>
                <span style={{ display: 'grid', gap: '0.15rem', minWidth: 0 }}>
                  <span className="a-row__label">{seoPageLabel(item.pageKey) || 'Sayfa seçilmedi'}</span>
                  <span className="a-row__meta" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {[item.trTitle, item.enTitle].filter(Boolean).join('  /  ') || 'Başlık yok'}
                  </span>
                </span>
                <StatusBadge status={item.status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {missing.length > 0 && items.length > 0 ? (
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
      ) : null}
    </div>
  );
}
