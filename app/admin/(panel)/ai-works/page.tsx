import type { Metadata } from 'next';

import { requireCapability } from '@/lib/admin/auth';
import { getListData } from '@/lib/admin/lists';
import type { ListRow } from '@/lib/admin/lists.shared';

import { ListError } from '../_bulk/ListError';
import { AiWorksList } from './AiWorksList';

export const metadata: Metadata = { title: 'AI Çalışmalar' };

export default async function AiWorksPage() {
  await requireCapability('content.edit');
  let data: { rows: ListRow[]; trashCount: number };
  try {
    data = await getListData('aiWork');
  } catch (e) {
    console.error('[admin/ai-works] list failed', e instanceof Error ? e.message : 'unknown');
    return <ListError index="02" title="AI Çalışmalar" href="/admin/ai-works" />;
  }
  return <AiWorksList initial={data.rows} trashCount={data.trashCount} />;
}
