import type { Metadata } from 'next';
import Link from 'next/link';

import { requireCapability } from '@/lib/admin/auth';

import { PageHeader } from '../../../_ui/PageHeader';
import { RedirectForm } from '../RedirectForm';
import '../redirects.css';

export const metadata: Metadata = { title: 'Yeni yönlendirme' };

/** Prefill from ?from= (e.g. a link from another screen); the form validates it like any input. */
export default async function NewRedirectPage({ searchParams }: { searchParams: Promise<{ from?: string | string[] }> }) {
  await requireCapability('redirects.manage');
  const { from } = await searchParams;
  const prefill = typeof from === 'string' ? from.slice(0, 300) : '';
  return (
    <div className="a-page">
      <p className="a-fine a-redirects-crumb">
        <Link className="a-link" href="/admin/redirects">
          Yönlendirmeler
        </Link>
      </p>
      <PageHeader title="Yeni yönlendirme" intro="Eski adresi yazın, ziyaretçinin gideceği yeni adresi seçin." />
      <RedirectForm id={null} initial={{ from: prefill, to: '', permanent: true, enabled: true, note: '' }} />
    </div>
  );
}
