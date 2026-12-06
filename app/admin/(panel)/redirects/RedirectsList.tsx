'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState, useTransition } from 'react';

import type { RedirectRow } from '@/lib/admin/redirects';
import type { BulkResult } from '@/lib/admin/types';
import { findRedirectProblems, REDIRECT_PROBLEM_LABELS } from '@/lib/redirects.shared';

import { BulkBar } from '../../_ui/BulkBar';
import { ButtonLink } from '../../_ui/Button';
import { ConfirmDialog } from '../../_ui/ConfirmDialog';
import { EmptyState } from '../../_ui/EmptyState';
import { ListTable, type ListColumn } from '../../_ui/ListTable';
import { Pagination } from '../../_ui/Pagination';
import { RelativeTime } from '../../_ui/RelativeTime';
import type { RowAction } from '../../_ui/RowActions';
import { SearchInput } from '../../_ui/SearchInput';
import { StatusTabs } from '../../_ui/StatusTabs';
import { useToast } from '../../_ui/Toast';
import { useListState } from '../../_ui/useListState';
import { setRedirectsEnabledAction, trashRedirectsAction } from './actions';

type Tab = 'all' | 'enabled' | 'disabled' | 'problems';

const TAB_LABELS: Record<Tab, string> = {
  all: 'Tümü',
  enabled: 'Etkin',
  disabled: 'Devre dışı',
  problems: 'Sorunlu',
};

const TABS = Object.keys(TAB_LABELS) as Tab[];

function matches(row: RedirectRow, q: string): boolean {
  if (!q) return true;
  const needle = q.toLocaleLowerCase('tr');
  return [row.from, row.to, row.note].some((v) => v.toLocaleLowerCase('tr').includes(needle));
}

function editHref(id: string): string {
  return `/admin/redirects/${encodeURIComponent(id)}`;
}

/** Toast text for a bulk result: counts plus the first failure reason. */
function bulkMessage(res: BulkResult, verb: string): { ok: boolean; text: string } {
  if (res.failed.length === 0) return { ok: true, text: `${res.done.length} yönlendirme ${verb}.` };
  const first = res.failed[0];
  const reason = first.label && first.label !== 'Toplu işlem' ? `${first.label}: ${first.error}` : first.error;
  const prefix = res.done.length > 0 ? `${res.done.length} yönlendirme ${verb}; ${res.failed.length} başarısız. ` : '';
  return { ok: false, text: `${prefix}${reason}` };
}

export function RedirectsList({ rows, siteHosts }: { rows: RedirectRow[]; siteHosts: string[] }) {
  const router = useRouter();
  const toast = useToast();
  const list = useListState<Tab>({ pageSize: 50 });
  const [selected, setSelected] = useState<string[]>([]);
  const [trashTarget, setTrashTarget] = useState<RedirectRow | null>(null);
  const [busy, startBusy] = useTransition();

  const tab: Tab = TABS.includes(list.status) ? list.status : 'all';
  const problems = useMemo(() => findRedirectProblems(rows, siteHosts), [rows, siteHosts]);

  const counts = useMemo(() => {
    const c: Record<Tab, number> = { all: rows.length, enabled: 0, disabled: 0, problems: problems.size };
    for (const r of rows) c[r.enabled ? 'enabled' : 'disabled'] += 1;
    return c;
  }, [rows, problems]);

  const filtered = useMemo(
    () =>
      rows.filter((r) => {
        if (tab === 'enabled' && !r.enabled) return false;
        if (tab === 'disabled' && r.enabled) return false;
        if (tab === 'problems' && !problems.has(r.id)) return false;
        return matches(r, list.q);
      }),
    [rows, tab, problems, list.q],
  );
  const { pageRows, pageCount, page } = list.paginate(filtered);

  const finish = (res: BulkResult, verb: string) => {
    const msg = bulkMessage(res, verb);
    if (msg.ok) toast.success(msg.text);
    else toast.error(msg.text);
    setSelected((prev) => prev.filter((id) => !res.done.includes(id)));
    if (res.done.length > 0) router.refresh();
  };

  const runToggle = (ids: string[], enabled: boolean) =>
    new Promise<void>((resolve) => {
      startBusy(async () => {
        const res = await setRedirectsEnabledAction(ids, enabled);
        finish(res, enabled ? 'etkinleştirildi' : 'devre dışı bırakıldı');
        resolve();
      });
    });

  const runTrash = (ids: string[]) =>
    new Promise<void>((resolve) => {
      startBusy(async () => {
        const res = await trashRedirectsAction(ids);
        setTrashTarget(null);
        finish(res, 'çöpe taşındı');
        resolve();
      });
    });

  const rowActions = (row: RedirectRow): RowAction[] => [
    { label: 'Düzenle', href: editHref(row.id) },
    row.enabled
      ? { label: 'Devre dışı bırak', onSelect: () => void runToggle([row.id], false), disabled: busy }
      : { label: 'Etkinleştir', onSelect: () => void runToggle([row.id], true), disabled: busy },
    ...(row.enabled && row.from.startsWith('/') ? [{ label: 'Dene', href: row.from, external: true }] : []),
    { label: 'Çöpe taşı', variant: 'danger', onSelect: () => setTrashTarget(row), disabled: busy },
  ];

  const columns: ListColumn<RedirectRow>[] = [
    {
      key: 'from',
      header: 'Kaynak',
      render: (row) => {
        const problem = problems.get(row.id);
        return (
          <span className="a-redirects-from">
            <Link className="a-mono" href={editHref(row.id)}>
              {row.from || '—'}
            </Link>
            {problem ? <span className="a-redirects-problem">{REDIRECT_PROBLEM_LABELS[problem]}</span> : null}
            {row.note ? <span className="a-fine">{row.note}</span> : null}
          </span>
        );
      },
    },
    {
      key: 'to',
      header: 'Hedef',
      render: (row) => <span className="a-mono a-redirects-to">{row.to || '—'}</span>,
    },
    {
      key: 'code',
      header: 'Tür',
      width: '7.5rem',
      render: (row) => (
        <span className="a-redirects-code">
          <span className="a-mono">{row.permanent ? '308' : '307'}</span> {row.permanent ? 'Kalıcı' : 'Geçici'}
        </span>
      ),
    },
    {
      key: 'state',
      header: 'Durum',
      width: '7.5rem',
      render: (row) => (
        <span className={`a-redirects-state${row.enabled ? '' : ' is-off'}`}>{row.enabled ? 'Etkin' : 'Devre dışı'}</span>
      ),
    },
    {
      key: 'updated',
      header: 'Güncellendi',
      width: '9rem',
      mono: true,
      render: (row) => (row.updatedAt ? <RelativeTime iso={row.updatedAt} /> : <span className="a-faint">—</span>),
    },
  ];

  if (rows.length === 0) {
    return (
      <EmptyState
        title="Henüz yönlendirme yok"
        action={
          <ButtonLink href="/admin/redirects/new" icon="plus" variant="primary">
            Yeni yönlendirme
          </ButtonLink>
        }
      >
        Adresi değişen bir sayfa için eski yolu yeni sayfaya bağlayın; ziyaretçiler ve arama motorları doğru yere gider.
      </EmptyState>
    );
  }

  return (
    <>
      <div className="a-redirects-toolbar">
        <StatusTabs<Tab>
          label="Duruma göre filtrele"
          tabs={TABS.map((value) => ({ value, label: TAB_LABELS[value], count: counts[value] }))}
          value={tab}
          onChange={list.setStatus}
        />
        <SearchInput value={list.q} onChange={list.setQ} label="Yönlendirme ara" placeholder="Kaynak, hedef ya da not…" />
      </div>

      <ListTable<RedirectRow>
        caption="Yönlendirmeler"
        rows={pageRows}
        columns={columns}
        getId={(r) => r.id}
        getLabel={(r) => r.from || r.id}
        selectable
        selected={selected}
        onSelectedChange={setSelected}
        rowActions={rowActions}
        loading={false}
        empty={list.q ? 'Aramayla eşleşen yönlendirme yok.' : 'Bu filtrede yönlendirme yok.'}
      />
      <Pagination page={page} pageCount={pageCount} onPage={list.setPage} />

      <BulkBar
        count={selected.length}
        onClear={() => setSelected([])}
        actions={[
          { label: 'Etkinleştir', onRun: () => runToggle(selected, true) },
          { label: 'Devre dışı bırak', onRun: () => runToggle(selected, false) },
          {
            label: 'Çöpe taşı',
            variant: 'danger',
            onRun: () => runTrash(selected),
            confirm: {
              title: `${selected.length} yönlendirme çöpe taşınsın mı?`,
              body: 'Bu adresler 1 dakika içinde yönlendirmeyi bırakır. Çöp Kutusu’ndan 30 gün içinde geri yükleyebilirsiniz.',
              confirmLabel: 'Çöpe taşı',
            },
          },
        ]}
      />

      <ConfirmDialog
        open={trashTarget !== null}
        title="Yönlendirme çöpe taşınsın mı?"
        confirmLabel="Çöpe taşı"
        tone="danger"
        busy={busy}
        onCancel={() => setTrashTarget(null)}
        onConfirm={() => trashTarget && void runTrash([trashTarget.id])}
      >
        <span className="a-mono">{trashTarget?.from}</span> adresi 1 dakika içinde yönlendirmeyi bırakır. Çöp Kutusu’ndan 30
        gün içinde geri yükleyebilirsiniz.
      </ConfirmDialog>
    </>
  );
}
