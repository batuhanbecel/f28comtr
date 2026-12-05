'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTransition } from 'react';

import { adminHrefFor, TYPE_LABELS } from '@/lib/admin/routes';
import { ACTIVITY_LABELS, type ActivityAction, type ActivityEntry } from '@/lib/admin/types';

import { SelectField } from '../../_ui/Field';
import { ListTable, type ListColumn } from '../../_ui/ListTable';
import { Pagination } from '../../_ui/Pagination';
import { formatAbsolute, RelativeTime } from '../../_ui/RelativeTime';
import { useListState } from '../../_ui/useListState';
import { ACTIVITY_LIMIT, isLinkableTarget, type PeriodDays } from './filters';

export interface ActorOption {
  value: string;
  label: string;
}

export interface ActivityFilterState {
  days: PeriodDays;
  actorId: string;
  action: ActivityAction | '';
}

const PAGE_SIZE = 50;

const ACTION_OPTIONS = [
  { value: '', label: 'Tüm işlemler' },
  ...(Object.entries(ACTIVITY_LABELS) as [ActivityAction, string][])
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label, 'tr')),
];

function Target({ entry }: { entry: ActivityEntry }) {
  if (!entry.targetId && !entry.label) return <span className="a-faint">—</span>;
  const typeLabel = entry.targetType ? (TYPE_LABELS[entry.targetType] ?? entry.targetType) : null;
  const label = entry.label || typeLabel || entry.targetId;
  return (
    <span className="a-users-target">
      {isLinkableTarget(entry) ? (
        <Link className="a-link" href={adminHrefFor(entry.targetType as string, entry.targetId as string)}>
          {label}
        </Link>
      ) : (
        <span>{label}</span>
      )}
      {typeLabel && label !== typeLabel ? <span className="a-users-target__type">{typeLabel}</span> : null}
    </span>
  );
}

const COLUMNS: ListColumn<ActivityEntry>[] = [
  {
    key: 'at',
    header: 'Zaman',
    width: '12rem',
    mono: true,
    render: (e) => (
      <span className="a-users-when">
        <span suppressHydrationWarning>{formatAbsolute(e.at)}</span>
        <RelativeTime iso={e.at} />
      </span>
    ),
  },
  { key: 'actor', header: 'Kullanıcı', width: '12rem', render: (e) => e.actor?.name || <span className="a-faint">—</span> },
  { key: 'action', header: 'İşlem', width: '11rem', render: (e) => ACTIVITY_LABELS[e.action] ?? e.action },
  { key: 'target', header: 'Hedef', render: (e) => <Target entry={e} /> },
  {
    key: 'detail',
    header: 'Ayrıntı',
    render: (e) => (e.detail ? <span className="a-users-detail">{e.detail}</span> : <span className="a-faint">—</span>),
  },
];

export function ActivityView({
  entries,
  filters,
  actors,
  periods,
}: {
  entries: ActivityEntry[];
  filters: ActivityFilterState;
  actors: ActorOption[];
  periods: readonly PeriodDays[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const list = useListState({ pageSize: PAGE_SIZE });
  const [pending, start] = useTransition();

  const setFilter = (key: 'donem' | 'kullanici' | 'islem', value: string) => {
    const next = new URLSearchParams(params.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    next.delete('page');
    const qs = next.toString();
    start(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
  };

  const { pageRows, pageCount, page } = list.paginate(entries);
  const filtered = Boolean(filters.actorId || filters.action);

  return (
    <>
      <div className="a-users-filters" role="group" aria-label="Etkinlik filtreleri">
        <SelectField<string>
          label="Dönem"
          value={String(filters.days)}
          options={periods.map((d) => ({ value: String(d), label: `Son ${d} gün` }))}
          onChange={(v) => setFilter('donem', v === '7' ? '' : v)}
        />
        <SelectField<string>
          label="Kullanıcı"
          value={filters.actorId}
          options={[{ value: '', label: 'Tüm kullanıcılar' }, ...actors]}
          onChange={(v) => setFilter('kullanici', v)}
        />
        <SelectField<string>
          label="İşlem"
          value={filters.action}
          options={ACTION_OPTIONS}
          onChange={(v) => setFilter('islem', v)}
        />
      </div>

      <p className="a-fine" aria-live="polite" style={{ margin: '0 0 0.5rem' }}>
        <span className="a-mono">{entries.length}</span> kayıt
        {entries.length >= ACTIVITY_LIMIT ? ` — en yeni ${ACTIVITY_LIMIT} kayıt gösteriliyor; dönemi daraltın.` : ''}
      </p>

      <ListTable<ActivityEntry>
        caption="Etkinlik günlüğü"
        rows={pageRows}
        columns={COLUMNS}
        getId={(e) => e._key}
        loading={pending}
        empty={filtered ? 'Bu filtrelerle eşleşen kayıt yok.' : 'Bu dönemde kayıt yok.'}
      />
      <Pagination page={page} pageCount={pageCount} onPage={list.setPage} />
    </>
  );
}
