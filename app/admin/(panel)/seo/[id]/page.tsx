import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { requireCapability } from '@/lib/admin/auth';
import { isContentDocId } from '@/lib/admin/docs';

import { getSeo, takenPageKeys } from '../data';
import { SeoEditor } from '../SeoEditor';
import { seoPageLabel } from '../shared';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  await requireCapability('seo.edit');
  const { id } = await params;
  if (!isContentDocId(id)) return { title: 'SEO' };
  const data = await getSeo(id);
  return { title: seoPageLabel(data?.form.pageKey) || 'SEO' };
}

export default async function SeoEditPage({ params }: { params: Promise<{ id: string }> }) {
  await requireCapability('seo.edit');
  const { id } = await params;
  if (!isContentDocId(id)) notFound();
  const [data, takenKeys] = await Promise.all([getSeo(id), takenPageKeys(id)]);
  if (!data) notFound();
  return <SeoEditor key={id} id={id} initial={data.form} status={data.status} exists takenKeys={takenKeys} />;
}
