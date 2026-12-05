import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { listArtistOptions } from '@/lib/admin/artists';
import { requireAdmin } from '@/lib/admin/auth';
import { getProductionProject } from '@/lib/admin/production';

import { ProductionEditor } from '../ProductionEditor';

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  await requireAdmin();
  const { id } = await params;
  if (!ID_RE.test(id) || id.startsWith('drafts.')) return { title: 'Proje' };
  const data = await getProductionProject(id);
  return { title: data?.form.title || data?.form.brand || 'Proje' };
}

export default async function ProductionEditPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  if (!ID_RE.test(id) || id.startsWith('drafts.')) notFound();
  const [data, artists] = await Promise.all([getProductionProject(id), listArtistOptions()]);
  if (!data) notFound();
  return <ProductionEditor key={id} id={id} initial={data.form} status={data.status} exists artists={artists} />;
}
