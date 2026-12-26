import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { getAiWork } from '@/lib/admin/aiWorks';
import { listArtistOptions } from '@/lib/admin/artists';
import { requireCapability } from '@/lib/admin/auth';
import { isContentDocId } from '@/lib/admin/docs';
import { getWorkSeoRaw } from '@/lib/admin/workSeo';
import { aiWorkSeoToForm } from '@/lib/admin/workSeo.shared';

import { AiWorkEditor } from '../AiWorkEditor';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  await requireCapability('content.edit');
  const { id } = await params;
  if (!isContentDocId(id)) return { title: 'AI iş' };
  const data = await getAiWork(id);
  return { title: data?.form.brand || 'AI iş' };
}

export default async function AiWorkEditPage({ params }: { params: Promise<{ id: string }> }) {
  await requireCapability('content.edit');
  const { id } = await params;
  if (!isContentDocId(id)) notFound();
  const [data, artists, seo] = await Promise.all([getAiWork(id), listArtistOptions(), getWorkSeoRaw(id, 'aiWork')]);
  if (!data) notFound();
  return (
    <AiWorkEditor
      key={id}
      id={id}
      initial={{ ...data.form, seo: aiWorkSeoToForm(seo) }}
      status={data.status}
      exists
      brandKey={data.brandKey}
      artists={artists}
    />
  );
}
