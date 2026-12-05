import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { requireCapability } from '@/lib/admin/auth';
import { adminClient } from '@/lib/admin/client';
import { assertDocId, docLabel, toDraftId } from '@/lib/admin/docs';
import { SCHEDULABLE_TYPES } from '@/lib/admin/schedule.shared';

import { PageHeader } from '../../../_ui/PageHeader';
import '../schedule.css';
import { ScheduleForm } from './ScheduleForm';

export const metadata: Metadata = { title: 'Yayın planla' };

export default async function NewSchedulePage({ searchParams }: { searchParams: Promise<{ id?: string; type?: string }> }) {
  await requireCapability('schedule.manage');
  const { id, type } = await searchParams;
  if (typeof type !== 'string' || !(SCHEDULABLE_TYPES as readonly string[]).includes(type)) notFound();
  let docId: string;
  try {
    docId = assertDocId(id);
  } catch {
    notFound();
  }
  const { published, draft } = await adminClient().fetch<{
    published: Record<string, unknown> | null;
    draft: Record<string, unknown> | null;
  }>(`{"published": *[_id == $id][0], "draft": *[_id == $draftId][0]}`, { id: docId, draftId: toDraftId(docId) });
  const doc = draft ?? published;
  if (!doc || doc._type !== type) notFound();

  return (
    <div className="a-page">
      <PageHeader index="12" title="Yayın planla" intro="Seçtiğiniz zamanda içerik otomatik yayınlanır ya da yayından kalkar." />
      <ScheduleForm
        docId={docId}
        docType={type}
        label={docLabel(doc, type)}
        hasDraft={Boolean(draft)}
        isPublished={Boolean(published)}
      />
    </div>
  );
}
