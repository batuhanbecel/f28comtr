import type { Metadata } from 'next';
import { Suspense } from 'react';

import { requireCapability } from '@/lib/admin/auth';
import { BACKUP_ROUTE, exportDataset, restoreCommands } from '@/lib/admin/backup';
import { can } from '@/lib/admin/permissions';

import { PageHeader } from '../../_ui/PageHeader';
import { CachePurgeButton } from './CachePurgeButton';
import { HealthChecks, HealthChecksSkeleton } from './HealthChecks';
import { RecheckButton } from './RecheckButton';
import './health.css';

export const metadata: Metadata = { title: 'Site Sağlığı' };

export default async function HealthPage() {
  const user = await requireCapability('health.view');
  const canBackup = can(user.role, 'backup.export');
  const canFull = can(user.role, 'backup.full');
  const canPurge = can(user.role, 'cache.purge');
  const ds = exportDataset();
  const cmds = restoreCommands(ds);

  return (
    <div className="a-page">
      <PageHeader
        index="17"
        title="Site Sağlığı"
        intro="Ayarlar, bağlantılar ve içerik eksikleri tek ekranda. Her satır sorunu ve nasıl düzeltileceğini söyler."
        actions={<RecheckButton />}
      />

      <Suspense fallback={<HealthChecksSkeleton />}>
        <HealthChecks />
      </Suspense>

      {canBackup || canPurge ? (
        <section className="a-health-section a-health-maint" aria-labelledby="a-health-maint">
          <h2 id="a-health-maint" className="a-eyebrow a-health-section__title">
            Bakım
          </h2>

          {canPurge ? (
            <div className="a-health-tool">
              <div className="a-health-body">
                <h3 className="a-health-title">Siteyi yenile</h3>
                <p className="a-health-text">
                  Sitedeki tüm sayfaların önbelleğini temizler. Studio&apos;da yapılan bir değişiklik siteye yansımadıysa
                  kullanın.
                </p>
              </div>
              <div className="a-health-tool__actions">
                <CachePurgeButton />
              </div>
            </div>
          ) : null}

          {canBackup ? (
            <div className="a-health-tool">
              <div className="a-health-body">
                <h3 className="a-health-title">Yedek</h3>
                <p className="a-health-text">
                  Tüm içeriği (yayındaki belgeler ve taslaklar) tek bir NDJSON dosyası olarak indirir. Panel kullanıcıları,
                  etkinlik kaydı, mesajlar ve çöp gibi <span className="a-mono">admin.*</span> belgeleri dahil değildir.
                  Görsel dosyaları Sanity&apos;de kalır; dosya yalnızca onlara bağlantı içerir.
                </p>
                {canFull ? (
                  <p className="a-health-fix">
                    Tam yedek <span className="a-mono">admin.*</span> belgelerini de içerir (şifre özetleri, mesajlar). Dosyayı
                    güvenli bir yerde saklayın ve kimseyle paylaşmayın.
                  </p>
                ) : null}
                <details className="a-health-restore">
                  <summary>Yedekten geri yükleme (komut satırı)</summary>
                  <p className="a-health-text">
                    Panelde geri yükleme ekranı yoktur. Önce yedeği deneme amaçlı ayrı bir veri kümesine yükleyin, kontrol edin,
                    sonra asıl veri kümesine aktarın. Proje klasöründe, Sanity hesabıyla giriş yapmış olarak:
                  </p>
                  <pre className="a-health-code">
                    <code>{cmds.test.join('\n')}</code>
                  </pre>
                  <p className="a-health-text">
                    Asıl veri kümesine (<span className="a-mono">{ds}</span>) aktarma; aynı kimlikli belgelerin üzerine yazar,
                    yedekte olmayan belgeleri silmez:
                  </p>
                  <pre className="a-health-code">
                    <code>{cmds.replace}</code>
                  </pre>
                </details>
              </div>
              <div className="a-health-tool__actions">
                {/* Plain <a>: a <Link> would prefetch the route handler and start an export. */}
                <a className="a-btn a-btn--secondary" href={BACKUP_ROUTE} download>
                  Yedeği indir
                </a>
                {canFull ? (
                  <a className="a-btn a-btn--ghost" href={`${BACKUP_ROUTE}?full=1`} download>
                    Tam yedek (admin.* dahil)
                  </a>
                ) : null}
              </div>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
