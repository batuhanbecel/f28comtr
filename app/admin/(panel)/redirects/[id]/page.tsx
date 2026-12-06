import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { requireCapability } from '@/lib/admin/auth';
import { isContentDocId } from '@/lib/admin/docs';
import { getRedirect, type RedirectRow } from '@/lib/admin/redirects';

import { PageHeader } from '../../../_ui/PageHeader';
import { RedirectForm } from '../RedirectForm';
import { RedirectsLoadError } from '../RedirectsLoadError';
import '../redirects.css';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  await requireCapability('redirects.manage');
  const { id } = await params;
  if (!isContentDocId(id)) return { title: 'Yönlendirme' };
  try {
    const row = await getRedirect(id);
    return { title: row?.from ? `Yönlendirme ${row.from}` : 'Yönlendirme' };
  } catch {
    return { title: 'Yönlendirme' };
  }
}

export default async function EditRedirectPage({ params }: { params: Promise<{ id: string }> }) {
  await requireCapability('redirects.manage');
  const { id } = await params;
  if (!isContentDocId(id)) notFound();

  let row: RedirectRow | null;
  try {
    row = await getRedirect(id);
  } catch (err) {
    console.error('[admin/redirects] load failed', err instanceof Error ? err.message : 'unknown');
    return (
      <div className="a-page">
        <RedirectsLoadError title="Yönlendirme yüklenemedi." />
      </div>
    );
  }
  if (!row) notFound();

  return (
    <div className="a-page">
      <p className="a-fine a-redirects-crumb">
        <Link className="a-link" href="/admin/redirects">
          Yönlendirmeler
        </Link>
      </p>
      <PageHeader title="Yönlendirmeyi düzenle" intro={<span className="a-mono">{row.from || '—'}</span>} />
      <RedirectForm
        key={id}
        id={id}
        initial={{ from: row.from, to: row.to, permanent: row.permanent, enabled: row.enabled, note: row.note }}
      />
    </div>
  );
}
