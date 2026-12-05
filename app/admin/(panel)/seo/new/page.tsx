import type { Metadata } from 'next';
import { randomUUID } from 'node:crypto';

import { requireCapability } from '@/lib/admin/auth';

import { emptySeoForm, takenPageKeys } from '../data';
import { SeoEditor } from '../SeoEditor';
import { isSeoPageKey } from '../shared';

export const metadata: Metadata = { title: 'Yeni SEO' };

/** Nothing is written until the first edit (autosave creates the draft). */
export default async function NewSeoPage({ searchParams }: { searchParams: Promise<{ pageKey?: string }> }) {
  await requireCapability('seo.edit');
  const { pageKey } = await searchParams;
  const id = randomUUID();
  const takenKeys = await takenPageKeys(id);
  const initialKey = isSeoPageKey(pageKey) && !takenKeys.includes(pageKey) ? pageKey : '';
  return <SeoEditor id={id} initial={emptySeoForm(initialKey)} status="draft" exists={false} takenKeys={takenKeys} />;
}
