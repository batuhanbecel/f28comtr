import type { Metadata } from 'next';
import Link from 'next/link';

import { requireCapability } from '@/lib/admin/auth';
import { PAGE_DOCS } from '@/lib/admin/pageFields';

import { ButtonLink } from '../../_ui/Button';
import { PageHeader } from '../../_ui/PageHeader';
import { StatusBadge } from '../../_ui/StatusBadge';
import { getSingletonSummaries } from './data';

export const metadata: Metadata = { title: 'Sayfa Metinleri' };

const dateFmt = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export default async function PagesIndex() {
  await requireCapability('pages.edit');
  const summaries = await getSingletonSummaries(PAGE_DOCS.map((d) => d.type));
  return (
    <div className="a-page">
      <PageHeader
        index="07"
        title="Sayfa metinleri"
        intro="Sayfaların başlıkları, açıklamaları ve etiketleri. Görseller ve işler kendi bölümlerinden yönetilir."
        actions={
          <ButtonLink href="/admin/seo" variant="secondary">
            SEO ayarları
          </ButtonLink>
        }
      />
      <ul className="a-rows" style={{ borderBottom: '1px solid var(--a-line)' }}>
        {PAGE_DOCS.map((d, i) => {
          const s = summaries[d.type];
          return (
            <li key={d.type}>
              <Link href={`/admin/pages/${d.type}`} className="a-row" style={{ alignItems: 'center' }}>
                <span style={{ display: 'grid', gap: '0.15rem', minWidth: 0 }}>
                  <span className="a-row__label">
                    <span className="a-mono a-faint">{String(i + 1).padStart(2, '0')}</span> {d.title}
                  </span>
                  <span className="a-row__meta">{d.intro}</span>
                </span>
                <span className="a-row__meta" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.75rem' }}>
                  {s.updatedAt ? <span className="a-mono">{dateFmt.format(new Date(s.updatedAt))}</span> : null}
                  {s.status === 'missing' ? <span>Henüz düzenlenmedi</span> : <StatusBadge status={s.status} />}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
