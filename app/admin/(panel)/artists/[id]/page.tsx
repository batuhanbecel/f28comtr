import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { getArtist } from '@/lib/admin/artistsAdmin';
import { requireAdmin } from '@/lib/admin/auth';

import { ArtistEditor } from '../ArtistEditor';

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  await requireAdmin();
  const { id } = await params;
  if (!ID_RE.test(id) || id.startsWith('drafts.')) return { title: 'Sanatçı' };
  const data = await getArtist(id);
  return { title: data?.form.fullName || 'Sanatçı' };
}

export default async function ArtistEditPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  if (!ID_RE.test(id) || id.startsWith('drafts.')) notFound();
  const data = await getArtist(id);
  if (!data) notFound();
  return <ArtistEditor key={id} id={id} initial={data.form} status={data.status} exists />;
}
