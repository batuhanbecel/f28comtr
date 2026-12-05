import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { requireAdmin } from '@/lib/admin/auth';
import { getPageDoc } from '@/lib/admin/pageFields';

import { getSingleton } from '../data';
import { PageCopyEditor } from '../PageCopyEditor';

export async function generateMetadata({ params }: { params: Promise<{ type: string }> }): Promise<Metadata> {
  await requireAdmin();
  const { type } = await params;
  return { title: getPageDoc(type)?.title ?? 'Sayfa metni' };
}

export default async function PageCopyPage({ params }: { params: Promise<{ type: string }> }) {
  await requireAdmin();
  const { type } = await params;
  const config = getPageDoc(type);
  if (!config) notFound();
  const data = await getSingleton(config.type, config.fields);
  return <PageCopyEditor key={type} config={config} initial={data.form} status={data.status} exists={data.exists} />;
}
