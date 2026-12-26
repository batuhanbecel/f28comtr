import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { getArtist } from '@/lib/admin/artistsAdmin';
import { requireCapability } from '@/lib/admin/auth';
import { isContentDocId } from '@/lib/admin/docs';

import { ArtistEditor } from '../ArtistEditor';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  await requireCapability('content.edit');
  const { id } = await params;
  if (!isContentDocId(id)) return { title: 'Sanatçı' };
  const data = await getArtist(id);
  return { title: data?.form.fullName || 'Sanatçı' };
}

export default async function ArtistEditPage({ params }: { params: Promise<{ id: string }> }) {
  await requireCapability('content.edit');
  const { id } = await params;
  if (!isContentDocId(id)) notFound();
  const data = await getArtist(id);
  if (!data) notFound();
  return <ArtistEditor key={id} id={id} initial={data.form} status={data.status} exists />;
}
