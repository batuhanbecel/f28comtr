import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { requireCapability } from '@/lib/admin/auth';
import { getMessage } from '@/lib/admin/messages';

import { PageHeader } from '../../../_ui/PageHeader';
import '../messages.css';
import { MessageView } from './MessageView';

export const metadata: Metadata = { title: 'Mesaj' };

export default async function MessagePage({ params }: { params: Promise<{ id: string }> }) {
  await requireCapability('messages.view');
  const { id } = await params;
  let message;
  try {
    message = await getMessage(decodeURIComponent(id));
  } catch {
    notFound();
  }
  if (!message) notFound();
  return (
    <div className="a-page">
      <PageHeader index="11" title="Mesaj" />
      <MessageView message={message} />
    </div>
  );
}
