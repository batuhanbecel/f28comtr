import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { listArtistOptions } from '@/lib/admin/artists';
import { requireAdmin } from '@/lib/admin/auth';
import { isContentDocId } from '@/lib/admin/docs';
import { getProductionProject } from '@/lib/admin/production';

import { ProductionEditor } from '../ProductionEditor';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  await requireAdmin();
  const { id } = await params;
  if (!isContentDocId(id)) return { title: 'Proje' };
  const data = await getProductionProject(id);
  return { title: data?.form.title || data?.form.brand || 'Proje' };
}

export default async function ProductionEditPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  if (!isContentDocId(id)) notFound();
  const [data, artists] = await Promise.all([getProductionProject(id), listArtistOptions()]);
  if (!data) notFound();
  return <ProductionEditor key={id} id={id} initial={data.form} status={data.status} exists artists={artists} />;
}
