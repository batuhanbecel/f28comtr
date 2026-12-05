import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { requireCapability } from '@/lib/admin/auth';
import { getMediaDetail } from '@/lib/admin/media';
import { ASSET_ID_RE, type MediaDetail } from '@/lib/admin/media.shared';

import { EmptyState } from '../../../_ui/EmptyState';
import { PageHeader } from '../../../_ui/PageHeader';
import { MediaDetailView } from '../MediaDetailView';
import '../media.css';

export const metadata: Metadata = { title: 'Görsel — Ortam Kütüphanesi' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireCapability('media.view');
  const { id } = await params;
  if (!ASSET_ID_RE.test(id)) notFound();

  let detail: MediaDetail | null;
  try {
    detail = await getMediaDetail(id);
  } catch {
    return (
      <div className="a-page">
        <PageHeader index="10" title="Görsel" />
        <EmptyState
          title="Görsel yüklenemedi"
          action={
            <Link className="a-link" href={`/admin/media/${encodeURIComponent(id)}`}>
              Tekrar dene
            </Link>
          }
        >
          Sanity’ye ulaşılamadı. Birkaç saniye sonra tekrar deneyin.
        </EmptyState>
      </div>
    );
  }
  if (!detail) notFound();

  return (
    <div className="a-page">
      <Link href="/admin/media" className="a-link a-media-back">
        ← Ortam Kütüphanesi
      </Link>
      <PageHeader index="10" title={detail.asset.filename} />
      <MediaDetailView detail={detail} />
    </div>
  );
}
