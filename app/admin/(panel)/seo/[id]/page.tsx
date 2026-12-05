import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { requireAdmin } from '@/lib/admin/auth';

import { getSeo, takenPageKeys } from '../data';
import { SeoEditor } from '../SeoEditor';
import { seoPageLabel } from '../shared';

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  await requireAdmin();
  const { id } = await params;
  if (!ID_RE.test(id) || id.startsWith('drafts.')) return { title: 'SEO' };
  const data = await getSeo(id);
  return { title: seoPageLabel(data?.form.pageKey) || 'SEO' };
}

export default async function SeoEditPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  if (!ID_RE.test(id) || id.startsWith('drafts.')) notFound();
  const [data, takenKeys] = await Promise.all([getSeo(id), takenPageKeys(id)]);
  if (!data) notFound();
  return <SeoEditor key={id} id={id} initial={data.form} status={data.status} exists takenKeys={takenKeys} />;
}
