'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { MESSAGE_TABS, type MessageRow, type MessageStatus, type MessageTab } from '@/lib/admin/messages.shared';

import { BulkBar, type BulkAction } from '../../_ui/BulkBar';
import { ListTable, type ListColumn } from '../../_ui/ListTable';
import { Pagination } from '../../_ui/Pagination';
import { RelativeTime } from '../../_ui/RelativeTime';
import type { RowAction } from '../../_ui/RowActions';
import { SearchInput } from '../../_ui/SearchInput';
import { StatusTabs } from '../../_ui/StatusTabs';
import { useToast } from '../../_ui/Toast';
import { useAdminUser } from '../../_ui/useAdminUser';
import { useListState } from '../../_ui/useListState';
import { deleteMessagesAction, setMessageStatusAction } from './actions';

export function MessagesList({
  rows,
  counts,
  page,
  pageCount,
  tab,
  q,
}: {
  rows: MessageRow[];
  counts: Record<MessageTab, number>;
  page: number;
  pageCount: number;
  tab: MessageTab;
  q: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const user = useAdminUser();
  const list = useListState<MessageTab>({ defaultStatus: 'inbox' });
  const [selected, setSelected] = useState<string[]>([]);
  const canManage = user.can('messages.manage');
  const canDelete = user.can('messages.delete');

  const move = async (ids: string[], status: MessageStatus, done: string) => {
    const res = await setMessageStatusAction(ids, status);
    if (res.ok) toast.success(done);
    else toast.error(res.error ?? 'İşlem yapılamadı.');
    setSelected((s) => s.filter((id) => !ids.includes(id)));
    router.refresh();
  };

  const remove = async (ids: string[]) => {
    const res = await deleteMessagesAction(ids);
    if (res.ok) toast.success('Kalıcı olarak silindi');
    else toast.error(res.error ?? 'Silinemedi.');
    setSelected((s) => s.filter((id) => !ids.includes(id)));
    router.refresh();
  };

  const columns: ListColumn<MessageRow>[] = [
    {
      key: 'from',
      header: 'Gönderen',
      width: '16rem',
      render: (r) => (
        <span className={r.status === 'unread' ? 'msg-row--unread' : undefined}>
          <Link className="a-link msg-from" href={`/admin/messages/${encodeURIComponent(r.id)}`}>
            {r.name || r.email}
          </Link>
          <small className="msg-email">{r.email}</small>
        </span>
      ),
    },
    {
      key: 'subject',
      header: 'Konu',
      render: (r) => (
        <span className={r.status === 'unread' ? 'msg-row--unread' : undefined}>
          <span className="msg-subject">{r.subject}</span>
          <span className="msg-snippet">{r.snippet}</span>
          {!r.emailSent ? <span className="msg-tag">E-posta gönderilemedi</span> : null}
        </span>
      ),
    },
    {
      key: 'date',
      header: 'Tarih',
      width: '8rem',
      mono: true,
      render: (r) => (r.receivedAt ? <RelativeTime iso={r.receivedAt} /> : '—'),
    },
  ];

  const rowActions = (r: MessageRow): RowAction[] => {
    const actions: RowAction[] = [{ label: 'Aç', href: `/admin/messages/${encodeURIComponent(r.id)}` }];
    if (!canManage) return actions;
    if (tab === 'trash') {
      actions.push({ label: 'Geri al', onSelect: () => void move([r.id], 'read', 'Geri alındı') });
    } else {
      actions.push(
        r.status === 'unread'
          ? { label: 'Okundu', onSelect: () => void move([r.id], 'read', 'Okundu olarak işaretlendi') }
          : { label: 'Okunmadı', onSelect: () => void move([r.id], 'unread', 'Okunmadı olarak işaretlendi') },
      );
      if (r.status !== 'archived') actions.push({ label: 'Arşivle', onSelect: () => void move([r.id], 'archived', 'Arşivlendi') });
      actions.push({ label: 'Çöpe taşı', variant: 'danger', onSelect: () => void move([r.id], 'trash', 'Çöpe taşındı') });
    }
    return actions;
  };

  const bulk: BulkAction[] = [];
  if (canManage) {
    if (tab === 'trash') {
      bulk.push({ label: 'Geri al', onRun: () => move(selected, 'read', 'Geri alındı') });
    } else {
      bulk.push(
        { label: 'Okundu işaretle', onRun: () => move(selected, 'read', 'Okundu olarak işaretlendi') },
        { label: 'Okunmadı işaretle', onRun: () => move(selected, 'unread', 'Okunmadı olarak işaretlendi') },
        { label: 'Arşivle', onRun: () => move(selected, 'archived', 'Arşivlendi') },
        { label: 'Çöpe taşı', variant: 'danger', onRun: () => move(selected, 'trash', 'Çöpe taşındı') },
      );
    }
  }
  if (tab === 'trash' && canDelete) {
    bulk.push({
      label: 'Kalıcı sil',
      variant: 'danger',
      onRun: () => remove(selected),
      confirm: { title: 'Seçili mesajlar kalıcı olarak silinsin mi?', body: 'Geri alınamaz.', confirmLabel: 'Kalıcı sil' },
    });
  }

  return (
    <>
      <StatusTabs
        tabs={MESSAGE_TABS.map((t) => ({ value: t.value, label: t.label, count: counts[t.value] }))}
        value={tab}
        onChange={(v) => {
          setSelected([]);
          list.setStatus(v);
        }}
      />
      <div className="msg-toolbar">
        <SearchInput value={q} onChange={list.setQ} label="Mesajlarda ara" placeholder="Ad, e-posta veya konu…" />
      </div>
      <ListTable
        caption="Mesajlar"
        rows={rows}
        columns={columns}
        getId={(r) => r.id}
        getLabel={(r) => `${r.name} — ${r.subject}`}
        selectable={canManage || canDelete}
        selected={selected}
        onSelectedChange={setSelected}
        rowActions={rowActions}
        empty="Mesaj yok."
      />
      <Pagination page={page} pageCount={pageCount} onPage={list.setPage} />
      <BulkBar count={selected.length} actions={bulk} onClear={() => setSelected([])} />
    </>
  );
}
