import type { Metadata } from 'next';
import { randomUUID } from 'node:crypto';

import { artistToForm } from '@/lib/admin/artist.shared';
import { requireCapability } from '@/lib/admin/auth';

import { ArtistEditor } from '../ArtistEditor';

export const metadata: Metadata = { title: 'Yeni sanatçı' };

/** Nothing is written until the first edit (autosave creates the draft). */
export default async function NewArtistPage() {
  await requireCapability('content.create');
  return <ArtistEditor id={randomUUID()} initial={artistToForm(null)} status="draft" exists={false} />;
}
