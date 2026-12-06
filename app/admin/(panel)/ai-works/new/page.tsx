import type { Metadata } from 'next';
import { randomUUID } from 'node:crypto';

import { aiWorkToForm } from '@/lib/admin/aiWork.shared';
import { listArtistOptions } from '@/lib/admin/artists';
import { requireCapability } from '@/lib/admin/auth';
import { emptyAiWorkSeoForm } from '@/lib/admin/workSeo.shared';

import { AiWorkEditor } from '../AiWorkEditor';

export const metadata: Metadata = { title: 'Yeni AI iş' };

/** Nothing is written until the first edit (autosave creates the draft). */
export default async function NewAiWorkPage() {
  await requireCapability('content.create');
  const artists = await listArtistOptions();
  return (
    <AiWorkEditor
      id={randomUUID()}
      initial={{ ...aiWorkToForm(null), seo: emptyAiWorkSeoForm() }}
      status="draft"
      exists={false}
      brandKey={null}
      artists={artists}
    />
  );
}
