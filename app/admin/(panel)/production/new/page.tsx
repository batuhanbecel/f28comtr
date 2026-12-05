import type { Metadata } from 'next';
import { randomUUID } from 'node:crypto';

import { listArtistOptions } from '@/lib/admin/artists';
import { requireAdmin } from '@/lib/admin/auth';
import { productionToForm } from '@/lib/admin/production.shared';

import { ProductionEditor } from '../ProductionEditor';

export const metadata: Metadata = { title: 'Yeni proje' };

/** Nothing is written until the first edit (autosave creates the draft). */
export default async function NewProductionPage() {
  await requireAdmin();
  const artists = await listArtistOptions();
  return <ProductionEditor id={randomUUID()} initial={productionToForm(null)} status="draft" exists={false} artists={artists} />;
}
