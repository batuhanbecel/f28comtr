import type { Metadata } from 'next';
import { Suspense } from 'react';

import { requireCapability } from '@/lib/admin/auth';
import { listRedirects, redirectSiteHosts, type RedirectRow } from '@/lib/admin/redirects';

import { ButtonLink } from '../../_ui/Button';
import { PageHeader } from '../../_ui/PageHeader';
import { RedirectsList } from './RedirectsList';
import { RedirectsLoadError } from './RedirectsLoadError';
import { RedirectsRowsSkeleton } from './RedirectsSkeleton';
import './redirects.css';

export const metadata: Metadata = { title: 'Yönlendirmeler' };

export default async function RedirectsPage() {
  await requireCapability('redirects.manage');

  let rows: RedirectRow[] | null = null;
  try {
    rows = await listRedirects();
  } catch (err) {
    console.error('[admin/redirects] list failed', err instanceof Error ? err.message : 'unknown');
  }

  return (
    <div className="a-page">
      <PageHeader
        index="09"
        title="Yönlendirmeler"
        intro="Eski ya da kısa adresleri yeni sayfalara gönderin. Değişiklikler 1 dakika içinde yayına girer."
        actions={
          <ButtonLink href="/admin/redirects/new" icon="plus" variant="primary">
            Yeni yönlendirme
          </ButtonLink>
        }
      />
      {rows === null ? (
        <RedirectsLoadError />
      ) : (
        <Suspense fallback={<RedirectsRowsSkeleton />}>
          <RedirectsList rows={rows} siteHosts={redirectSiteHosts()} />
        </Suspense>
      )}
    </div>
  );
}
