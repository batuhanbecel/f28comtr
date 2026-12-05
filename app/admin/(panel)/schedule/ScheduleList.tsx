'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';

import { adminHrefFor, adminScheduleHref, TYPE_LABELS } from '@/lib/admin/routes';
import {
  ACTION_LABELS,
  formatIstanbul,
  INFO_BANNER,
  SCHEDULE_TABS,
  STATUS_LABELS,
  tabOfStatus,
  type ScheduleRow,
  type ScheduleTab,
} from '@/lib/admin/schedule.shared';

import { ConfirmDialog } from '../../_ui/ConfirmDialog';
import { EmptyState } from '../../_ui/EmptyState';
import { ListTable, type ListColumn } from '../../_ui/ListTable';
import { Pagination } from '../../_ui/Pagination';
import { RelativeTime } from '../../_ui/RelativeTime';
import type { RowAction } from '../../_ui/RowActions';
import { StatusTabs } from '../../_ui/StatusTabs';
import { useToast } from '../../_ui/Toast';
import { useAdminUser } from '../../_ui/useAdminUser';
import { useListState } from '../../_ui/useListState';
import { cancelScheduleAction, runNowAction } from './actions';

export function ScheduleList({
  rows,
  lastCronAt,
  lastSweepAt,
}: {
  rows: ScheduleRow[];
  lastCronAt?: string;
  lastSweepAt?: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const user = useAdminUser();
  const canManage = user.can('schedule.manage');
  const list = useListState<ScheduleTab>({ defaultStatus: 'pending' });
  const [cancelling, setCancelling] = useState<ScheduleRow | null>(null);
  const [busy, setBusy] = useState(false);
  // Evaluated once per render batch; only decides whether "Şimdi çalıştır" shows.
  const [now] = useState(() => Date.now());

  const counts = useMemo(() => {
    const c: Record<ScheduleTab, number> = { pending: 0, done: 0, failed: 0, cancelled: 0 };
    for (const r of rows) c[tabOfStatus(r.status)] += 1;
    return c;
  }, [rows]);
  const tab = SCHEDULE_TABS.some((t) => t.value === list.status) ? list.status : 'pending';
  const filtered = useMemo(() => rows.filter((r) => tabOfStatus(r.status) === tab), [rows, tab]);
  const { pageRows, pageCount, page } = list.paginate(filtered);

  const run = async (row: ScheduleRow) => {
    setBusy(true);
    const res = await runNowAction(row.id);
    setBusy(false);
    if (res.ok) toast.success('Çalıştırıldı');
    else toast.error(res.error ?? 'Çalıştırılamadı.');
    router.refresh();
  };

  const cancel = async () => {
    if (!cancelling) return;
    setBusy(true);
    const res = await cancelScheduleAction(cancelling.id);
    setBusy(false);
    setCancelling(null);
    if (res.ok) toast.success('Plan iptal edildi');
    else toast.error(res.error ?? 'İptal edilemedi.');
    router.refresh();
  };

  const columns: ListColumn<ScheduleRow>[] = [
    {
      key: 'doc',
      header: 'İçerik',
      render: (r) => (
        <>
          <Link className="a-link sch-doclink" href={adminHrefFor(r.docType, r.docId)}>
            {r.label || r.docId}
          </Link>
          {r.status === 'failed' && r.error ? <span className="sch-error">{r.error}</span> : null}
        </>
      ),
    },
    { key: 'type', header: 'Tür', render: (r) => TYPE_LABELS[r.docType] ?? r.docType, width: '9rem' },
    { key: 'action', header: 'İşlem', render: (r) => ACTION_LABELS[r.action], width: '9rem' },
    { key: 'runAt', header: 'Zaman', render: (r) => formatIstanbul(r.runAt), mono: true, width: '10rem' },
    { key: 'by', header: 'Oluşturan', render: (r) => r.createdByName || '—', width: '9rem' },
    {
      key: 'status',
      header: 'Durum',
      render: (r) => (
        <span className={r.status === 'failed' ? 'sch-status--failed' : undefined}>
          {STATUS_LABELS[r.status]}
          {r.status === 'done' && r.executedAt ? (
            <>
              {' · '}
              <RelativeTime iso={r.executedAt} />
            </>
          ) : null}
        </span>
      ),
      width: '9rem',
    },
  ];

  const rowActions = (r: ScheduleRow): RowAction[] => {
    const actions: RowAction[] = [];
    if (canManage && r.status === 'pending') {
      actions.push({ label: 'İptal et', variant: 'danger', onSelect: () => setCancelling(r), disabled: busy });
      if (Date.parse(r.runAt) <= now) actions.push({ label: 'Şimdi çalıştır', onSelect: () => void run(r), disabled: busy });
      actions.push({ label: 'Yeniden planla', href: adminScheduleHref(r.docId, r.docType) });
    }
    actions.push({ label: 'Düzenle', href: adminHrefFor(r.docType, r.docId) });
    return actions;
  };

  return (
    <>
      <p className="sch-banner" role="note">
        {INFO_BANNER}
      </p>
      <dl className="sch-times">
        <div>
          <dt>Son günlük kontrol:</dt>
          <dd>{lastCronAt ? <RelativeTime iso={lastCronAt} /> : 'henüz yok'}</dd>
        </div>
        <div>
          <dt>Son panel kontrolü:</dt>
          <dd>{lastSweepAt ? <RelativeTime iso={lastSweepAt} /> : 'henüz yok'}</dd>
        </div>
      </dl>
      <StatusTabs
        tabs={SCHEDULE_TABS.map((t) => ({ value: t.value, label: t.label, count: counts[t.value] }))}
        value={tab}
        onChange={list.setStatus}
      />
      <ListTable
        caption="Planlı işlemler"
        rows={pageRows}
        columns={columns}
        getId={(r) => r.id}
        getLabel={(r) => r.label}
        rowActions={rowActions}
        empty={
          <EmptyState title="Planlı işlem yok">
            Bir içeriğin düzenleme sayfasındaki &quot;Planla&quot; bağlantısından zamanlama ekleyin.
          </EmptyState>
        }
      />
      <Pagination page={page} pageCount={pageCount} onPage={list.setPage} />
      <ConfirmDialog
        open={cancelling !== null}
        title="Plan iptal edilsin mi?"
        confirmLabel="İptal et"
        tone="danger"
        busy={busy}
        onConfirm={() => void cancel()}
        onCancel={() => setCancelling(null)}
      >
        {cancelling ? `"${cancelling.label}" için ${ACTION_LABELS[cancelling.action].toLowerCase()} planı kaldırılacak.` : null}
      </ConfirmDialog>
    </>
  );
}
