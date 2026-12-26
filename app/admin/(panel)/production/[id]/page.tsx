import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { listArtistOptions } from '@/lib/admin/artists';
import { requireCapability } from '@/lib/admin/auth';
import { isContentDocId } from '@/lib/admin/docs';
import { getProductionProject } from '@/lib/admin/production';
import { getWorkSeoRaw } from '@/lib/admin/workSeo';
import { productionSeoToForm } from '@/lib/admin/workSeo.shared';

import { ProductionEditor } from '../ProductionEditor';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  await requireCapability('content.edit');
  const { id } = await params;
  if (!isContentDocId(id)) return { title: 'Proje' };
  const data = await getProductionProject(id);
  return { title: data?.form.title || data?.form.brand || 'Proje' };
}

export default async function ProductionEditPage({ params }: { params: Promise<{ id: string }> }) {
  await requireCapability('content.edit');
  const { id } = await params;
  if (!isContentDocId(id)) notFound();
  const [data, artists, seo] = await Promise.all([
    getProductionProject(id),
    listArtistOptions(),
    getWorkSeoRaw(id, 'productionProject'),
  ]);
  if (!data) notFound();
  return <ProductionEditor key={id} id={id} initial={{ ...data.form, seo: productionSeoToForm(seo) }} status={data.status} exists artists={artists} />;
}
