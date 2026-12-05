'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useState, useTransition } from 'react';

import { adminHrefFor, TYPE_LABELS } from '@/lib/admin/routes';

import { useAdminUser } from '../../_ui/AdminUserContext';
import { BulkBar, type BulkAction } from '../../_ui/BulkBar';
import { Button } from '../../_ui/Button';
import { ConfirmDialog } from '../../_ui/ConfirmDialog';
import { EmptyState } from '../../_ui/EmptyState';
import { ErrorState } from '../../_ui/ErrorState';
import { ListTable, type ListColumn } from '../../_ui/ListTable';
import { Pagination } from '../../_ui/Pagination';
import { RelativeTime } from '../../_ui/RelativeTime';
import type { RowAction } from '../../_ui/RowActions';
import { SearchInput } from '../../_ui/SearchInput';
import { StatusTabs } from '../../_ui/StatusTabs';
import { useToast } from '../../_ui/Toast';
import { useListState } from '../../_ui/useListState';
import { emptyTrashAction, purgeTrashAction, restoreTrashAction, restoreTrashBulkAction } from './actions';
import { TRASH_TABS, type TrashTabValue } from './tabs';

export interface TrashListRow {
  _id: string;
  originalId: string;
  originalType: string;
  label: string;
  deletedAt: string;
  deletedBy: { id: string; name: string } | null;
  purgeAfter: string;
  hasPublished: boolean;
  hasDraft: boolean;
  /** Whole days until the automatic purge (computed on the server). */
  remaining: number;
}

type Pending = { kind: 'purge'; ids: string[]; label: string } | { kind: 'empty' } | null;

export function TrashList({
  rows,
  counts,
  type,
  total,
  error,
}: {
  rows: TrashListRow[];
  counts: Record<string, number>;
  type: TrashTabValue;
  total: number;
  error: string | null;
}) {
  const router = useRouter();
  const toast = useToast();
  const { can } = useAdminUser();
  const list = useListState({ pageSize: 50 });
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Pending>(null);
  const [refreshing, startRefresh] = useTransition();

  const canRestore = can('trash.restore');
  const canPurge = can('trash.purge');

  const filtered = useMemo(() => {
    const q = list.q.trim().toLocaleLowerCase('tr');
    if (!q) return rows;
    return rows.filter((r) => `${r.label} ${r.originalId}`.toLocaleLowerCase('tr').includes(q));
  }, [rows, list.q]);
  const { pageRows, pageCount, page } = list.paginate(filtered);

  const refresh = () => startRefresh(() => router.refresh());
  const labelOf = (id: string) => rows.find((r) => r._id === id)?.label ?? 'Öğe';

  const restoreOne = async (row: TrashListRow) => {
    setBusy(true);
    try {
      const r = await restoreTrashAction(row._id);
      if (!r.ok) {
        toast.error(r.error ?? 'Geri yüklenemedi.');
        return;
      }
      const base = r.asDraft ? `“${row.label}” taslak olarak geri yüklendi.` : `“${row.label}” geri yüklendi.`;
      const href = r.originalType && r.originalId ? adminHrefFor(r.originalType, r.originalId) : null;
      toast.show([base, ...(r.warnings ?? [])].join(' '), {
        tone: r.warnings?.length ? 'info' : 'success',
        duration: r.warnings?.length ? 10_000 : 7000,
        action: href && href !== '/admin' ? { label: 'Düzenle', onClick: () => router.push(href) } : undefined,
      });
      setSelected((s) => s.filter((id) => id !== row._id));
      refresh();
    } finally {
      setBusy(false);
    }
  };

  const restoreMany = async (ids: string[]) => {
    const r = await restoreTrashBulkAction(ids);
    if (r.done.length > 0) {
      const msg = [`${r.done.length} öğe geri yüklendi.`, ...r.warnings].join(' ');
      toast.show(msg, { tone: r.warnings.length ? 'info' : 'success', duration: r.warnings.length ? 10_000 : 5000 });
    }
    for (const f of r.failed.slice(0, 3)) {
      toast.error(f.id ? `${labelOf(f.id)}: ${f.error}` : f.error);
    }
    setSelected((s) => s.filter((id) => !r.done.includes(id)));
    refresh();
  };

  const confirmPending = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      const r = pending.kind === 'empty' ? await emptyTrashAction() : await purgeTrashAction(pending.ids);
      if (!r.ok) {
        toast.error(r.error ?? 'Silinemedi.');
        return;
      }
      toast.success(r.purged ? `${r.purged} öğe kalıcı olarak silindi.` : 'Silinecek öğe kalmamış.');
      if (pending.kind === 'purge') setSelected((s) => s.filter((id) => !pending.ids.includes(id)));
      else setSelected([]);
      refresh();
    } finally {
      setBusy(false);
      setPending(null);
    }
  };

  const columns: ListColumn<TrashListRow>[] = [
    {
      key: 'label',
      header: 'Başlık',
      render: (r) => (
        <span className="tr-title">
          <span className="tr-title__label">{r.label}</span>
          <span className="a-faint tr-title__state">
            {r.hasPublished && r.hasDraft ? 'Yayın + taslak' : r.hasPublished ? 'Yayındaydı' : 'Yalnız taslak'}
          </span>
        </span>
      ),
    },
    { key: 'type', header: 'Tür', width: '10rem', render: (r) => TYPE_LABELS[r.originalType] ?? r.originalType },
    { key: 'by', header: 'Silen', width: '10rem', render: (r) => r.deletedBy?.name ?? '—' },
    { key: 'at', header: 'Silinme', width: '9rem', render: (r) => <RelativeTime iso={r.deletedAt} /> },
    {
      key: 'left',
      header: 'Kalan',
      width: '6rem',
      mono: true,
      render: (r) => <span className={r.remaining <= 3 ? 'tr-left is-soon' : 'tr-left'}>{r.remaining} gün</span>,
    },
  ];

  const rowActions = (r: TrashListRow): RowAction[] => {
    const out: RowAction[] = [];
    if (canRestore) out.push({ label: 'Geri yükle', onSelect: () => void restoreOne(r), disabled: busy });
    if (canPurge) {
      out.push({
        label: 'Kalıcı sil',
        variant: 'danger',
        disabled: busy,
        onSelect: () => setPending({ kind: 'purge', ids: [r._id], label: r.label }),
      });
    }
    return out;
  };

  const bulkActions: BulkAction[] = [];
  if (canRestore) bulkActions.push({ label: 'Geri yükle', variant: 'primary', onRun: () => restoreMany(selected) });
  if (canPurge) {
    bulkActions.push({
      label: 'Kalıcı sil',
      variant: 'danger',
      onRun: () => setPending({ kind: 'purge', ids: [...selected], label: `${selected.length} öğe` }),
    });
  }

  const tabs = TRASH_TABS.map((t) => ({
    value: t.value,
    label: t.label,
    count: counts[t.value] ?? 0,
    href: t.value === 'all' ? '/admin/trash' : `/admin/trash?type=${t.value}`,
  }));

  if (error) {
    return <ErrorState title="Çöp kutusu yüklenemedi" detail={error} retry={refresh} />;
  }

  const selectable = canRestore || canPurge;

  return (
    <div className="a-stack tr-list">
      <div className="tr-toolbar">
        <StatusTabs tabs={tabs} value={type} label="Türe göre filtrele" />
        <div className="tr-toolbar__right">
          <SearchInput value={list.q} onChange={list.setQ} label="Çöpte ara" placeholder="Başlık ara…" />
          {canPurge ? (
            <Button variant="danger" size="sm" disabled={busy || total === 0} onClick={() => setPending({ kind: 'empty' })}>
              Çöpü boşalt
            </Button>
          ) : null}
        </div>
      </div>

      {total === 0 ? (
        <EmptyState title="Çöp kutusu boş.">Silinen içerikler burada 30 gün boyunca geri yüklenebilir.</EmptyState>
      ) : (
        <>
          <ListTable
            rows={pageRows}
            columns={columns}
            getId={(r) => r._id}
            getLabel={(r) => r.label}
            selectable={selectable}
            selected={selected}
            onSelectedChange={setSelected}
            rowActions={rowActions}
            loading={refreshing && rows.length === 0}
            caption="Çöp kutusundaki içerikler"
            empty={list.q ? 'Sonuç yok — aramayı temizleyin.' : 'Bu türde silinen içerik yok.'}
          />
          <Pagination page={page} pageCount={pageCount} onPage={list.setPage} />
        </>
      )}

      {!canPurge ? <p className="a-hint">Kalıcı silme yalnızca yöneticilere açıktır.</p> : null}

      <BulkBar count={selected.length} actions={bulkActions} onClear={() => setSelected([])} />

      <ConfirmDialog
        open={pending !== null}
        title={
          pending?.kind === 'empty'
            ? `Çöp boşaltılsın mı? (${total} öğe)`
            : pending?.kind === 'purge'
              ? `“${pending.label}” kalıcı olarak silinsin mi?`
              : ''
        }
        confirmLabel={pending?.kind === 'empty' ? 'Çöpü boşalt' : 'Kalıcı sil'}
        tone="danger"
        busy={busy}
        onConfirm={() => void confirmPending()}
        onCancel={() => setPending(null)}
      >
        {pending?.kind === 'empty'
          ? `Çöpteki ${total} öğe kalıcı olarak silinir, geri alınamaz.`
          : 'Kalıcı olarak silinir, geri alınamaz.'}
      </ConfirmDialog>
    </div>
  );
}
