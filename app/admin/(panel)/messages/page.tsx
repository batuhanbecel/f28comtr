import type { Metadata } from 'next';

import { requireCapability } from '@/lib/admin/auth';
import { getMessageCounts, listMessages } from '@/lib/admin/messages';
import { isMessageTab } from '@/lib/admin/messages.shared';

import { PageHeader } from '../../_ui/PageHeader';
import { MessagesList } from './MessagesList';
import './messages.css';

export const metadata: Metadata = { title: 'Mesajlar' };

export default async function MessagesPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string; page?: string }>;
}) {
  await requireCapability('messages.view');
  const sp = await searchParams;
  const tab = isMessageTab(sp.status) ? sp.status : 'inbox';
  const q = typeof sp.q === 'string' ? sp.q.slice(0, 80) : '';
  const page = Number(sp.page);
  const [list, counts] = await Promise.all([
    listMessages({ status: tab, q, page: Number.isInteger(page) && page > 0 ? page : 1 }),
    getMessageCounts(),
  ]);
  return (
    <div className="a-page">
      <PageHeader index="11" title="Mesajlar" intro="İletişim formundan gelen mesajlar." />
      <MessagesList rows={list.rows} counts={counts} page={list.page} pageCount={list.pageCount} tab={tab} q={q} />
    </div>
  );
}
