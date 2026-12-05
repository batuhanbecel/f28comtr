import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { getAiWork } from '@/lib/admin/aiWorks';
import { listArtistOptions } from '@/lib/admin/artists';
import { requireAdmin } from '@/lib/admin/auth';

import { AiWorkEditor } from '../AiWorkEditor';

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  await requireAdmin();
  const { id } = await params;
  if (!ID_RE.test(id) || id.startsWith('drafts.')) return { title: 'AI iş' };
  const data = await getAiWork(id);
  return { title: data?.form.brand || 'AI iş' };
}

export default async function AiWorkEditPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  if (!ID_RE.test(id) || id.startsWith('drafts.')) notFound();
  const [data, artists] = await Promise.all([getAiWork(id), listArtistOptions()]);
  if (!data) notFound();
  return (
    <AiWorkEditor
      key={id}
      id={id}
      initial={data.form}
      status={data.status}
      exists
      brandKey={data.brandKey}
      artists={artists}
    />
  );
}
