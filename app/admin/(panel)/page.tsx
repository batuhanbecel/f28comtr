import type { Metadata } from 'next';
import Link from 'next/link';

import { requireAdmin } from '@/lib/admin/auth';
import { hasWriteToken } from '@/lib/admin/client';
import { getDashboardData, type DashboardItem } from '@/lib/admin/dashboard';

import { ButtonLink } from '../_ui/Button';
import { EmptyState } from '../_ui/EmptyState';
import { Icon } from '../_ui/Icon';
import { PageHeader } from '../_ui/PageHeader';

export const metadata: Metadata = { title: 'Genel Bakış' };

const rtf = new Intl.RelativeTimeFormat('tr', { numeric: 'auto' });
function relative(iso?: string): string {
  if (!iso) return '';
  const diff = (new Date(iso).getTime() - Date.now()) / 1000;
  const abs = Math.abs(diff);
  if (abs < 60) return rtf.format(Math.round(diff), 'second');
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
  if (abs < 86400 * 30) return rtf.format(Math.round(diff / 86400), 'day');
  return new Date(iso).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' });
}

function ItemList({ items, withTime, empty }: { items: DashboardItem[]; withTime?: boolean; empty: string }) {
  if (items.length === 0) return <p className="a-muted a-bento__empty">{empty}</p>;
  return (
    <ul className="a-rows">
      {items.map((item) => (
        <li key={`${item.type}:${item.id}`}>
          <Link href={item.href} className="a-row">
            <span className="a-row__label">{item.label}</span>
            <span className="a-row__meta">
              {item.typeLabel}
              {withTime && item.updatedAt ? ` · ${relative(item.updatedAt)}` : ''}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default async function AdminDashboardPage() {
  await requireAdmin();

  if (!hasWriteToken()) {
    return (
      <div className="a-page">
        <PageHeader index="01" title="Genel bakış" />
        <EmptyState title="Sanity yazma anahtarı eksik">
          Sunucuda <code>SANITY_API_WRITE_TOKEN</code> tanımlanmadan panel içerik okuyamaz ve kaydedemez. Vercel →
          Settings → Environment Variables bölümünden ekleyip yeniden dağıtın.
        </EmptyState>
      </div>
    );
  }

  const data = await getDashboardData();
  const { counts, health } = data;
  const healthTotal =
    health.missingAlt.length + health.missingSlug.length + health.duplicateSlugs.length + health.noImages.length;

  const stats = [
    { label: 'AI işler', value: counts.aiWorks, href: '/admin/ai-works' },
    { label: 'AI portfolyo görseli', value: counts.portfolio, href: '/admin/ai-portfolio' },
    { label: 'Sanatçı', value: counts.artists, href: '/admin/artists' },
    { label: 'Prodüksiyon işi', value: counts.production, href: '/admin/production' },
  ];

  return (
    <div className="a-page">
      <PageHeader
        index="01"
        title="Genel bakış"
        intro="Sitedeki içeriğin durumu, yayın bekleyen taslaklar ve düzeltilmesi gerekenler."
        actions={
          <>
            <ButtonLink href="/admin/ai-portfolio" icon="upload" variant="ghost">
              Görsel yükle
            </ButtonLink>
            <ButtonLink href="/admin/ai-works/new" icon="plus" variant="primary">
              Yeni AI iş
            </ButtonLink>
          </>
        }
      />

      <div className="a-bento">
        <section className="a-bento__cell a-bento__stats" aria-label="Sayılar">
          {stats.map((s) => (
            <Link key={s.label} href={s.href} className="a-stat">
              <span className="a-stat__value a-mono">{String(s.value).padStart(2, '0')}</span>
              <span className="a-stat__label">{s.label}</span>
            </Link>
          ))}
        </section>

        <section className="a-bento__cell a-bento__wide" aria-labelledby="dash-drafts">
          <h2 id="dash-drafts" className="a-bento__title">
            Yayın bekleyen taslaklar <span className="a-mono a-faint">{String(data.drafts.length).padStart(2, '0')}</span>
          </h2>
          <ItemList items={data.drafts} withTime empty="Bekleyen taslak yok — tüm değişiklikler yayında." />
        </section>

        <section className="a-bento__cell" aria-labelledby="dash-recent">
          <h2 id="dash-recent" className="a-bento__title">
            Son değişiklikler
          </h2>
          <ItemList items={data.recent} withTime empty="Henüz değişiklik yok." />
        </section>

        <section className="a-bento__cell a-bento__wide" aria-labelledby="dash-health">
          <h2 id="dash-health" className="a-bento__title">
            İçerik sağlığı{' '}
            <span className={`a-mono ${healthTotal ? 'a-warn' : 'a-ok'}`}>
              {healthTotal ? `${healthTotal} sorun` : 'temiz'}
            </span>
          </h2>
          {healthTotal === 0 ? (
            <p className="a-muted a-bento__empty">
              <Icon name="check" size={16} /> Alt metinler, slug’lar ve görseller yerinde.
            </p>
          ) : (
            <div className="a-health">
              {health.noImages.length ? (
                <div>
                  <h3 className="a-health__title">Görseli olmayan işler</h3>
                  <ItemList items={health.noImages} empty="" />
                </div>
              ) : null}
              {health.missingSlug.length ? (
                <div>
                  <h3 className="a-health__title">Slug eksik (sayfası açılmaz)</h3>
                  <ItemList items={health.missingSlug} empty="" />
                </div>
              ) : null}
              {health.duplicateSlugs.map((d) => (
                <div key={d.slug}>
                  <h3 className="a-health__title">
                    Aynı slug: <span className="a-mono">{d.slug}</span>
                  </h3>
                  <ItemList items={d.items} empty="" />
                </div>
              ))}
              {health.missingAlt.length ? (
                <div>
                  <h3 className="a-health__title">Alt metin eksik</h3>
                  <ItemList items={health.missingAlt} empty="" />
                </div>
              ) : null}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
