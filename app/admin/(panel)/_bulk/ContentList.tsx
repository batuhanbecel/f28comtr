'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState, type ReactNode } from 'react';

import Image from '@/components/Image';
import {
  countByStatus,
  countReview,
  filterRows,
  LIST_PAGE_SIZE,
  paginate,
  REVIEW_TAB_LABEL,
  scheduleLabel,
  type ListFilterStatus,
  type ListRow,
  type ListType,
} from '@/lib/admin/lists.shared';
import type { Capability } from '@/lib/admin/permissions';
import { previewRouteHref } from '@/lib/admin/preview.shared';
import { adminHrefFor, adminRevisionsHref, adminScheduleHref, publicHrefFor } from '@/lib/admin/routes';
import type { BulkResult } from '@/lib/admin/types';
import { coverSizes, type CoverSlot } from '@/lib/imageSizes';

import { OrderControls } from '../artists/OrderControls';
import { BulkBar, type BulkAction } from '../../_ui/BulkBar';
import { Button, ButtonLink } from '../../_ui/Button';
import { ConfirmDialog } from '../../_ui/ConfirmDialog';
import { EmptyState } from '../../_ui/EmptyState';
import { Icon } from '../../_ui/Icon';
import { ListTable, type ListColumn } from '../../_ui/ListTable';
import { PageHeader } from '../../_ui/PageHeader';
import { Pagination } from '../../_ui/Pagination';
import { RelativeTime } from '../../_ui/RelativeTime';
import type { RowAction } from '../../_ui/RowActions';
import { SearchInput } from '../../_ui/SearchInput';
import { SortableList, type SortableItemControls } from '../../_ui/SortableList';
import { StatusBadge } from '../../_ui/StatusBadge';
import { STATUS_TAB_LABELS, StatusTabs, type StatusTab } from '../../_ui/StatusTabs';
import { useToast } from '../../_ui/Toast';
import { useAdminUser } from '../../_ui/AdminUserContext';
import { useListState } from '../../_ui/useListState';
import { bulkPublish, bulkTrash, bulkUnpublish } from './actions';
import './lists.css';

type Outcome = { ok: boolean; error?: string };

export interface ListFilter {
  label: string;
  /** value 'all' is added in front. */
  options: { value: string; label: string }[];
  match: (row: ListRow, value: string) => boolean;
}

export interface ContentListProps {
  type: ListType;
  initial: ListRow[];
  trashCount: number;
  header: { index: string; title: string; intro?: string };
  newHref: string;
  newLabel: string;
  /** Capability that shows the 'Yeni ekle' button. */
  createCap: Capability;
  searchLabel: string;
  searchPlaceholder: string;
  sortLabel: string;
  empty: { title: string; body: string; action: string };
  /** Adds the grid/list toggle (AI works). */
  allowGrid?: boolean;
  filter?: ListFilter;
  reorder?: (id: string, rank: string) => Promise<Outcome>;
  unpublish: (id: string) => Promise<Outcome>;
  trash: (id: string) => Promise<Outcome>;
  /** Rendered at the end of the page. */
  after?: ReactNode;
}

const ROW_SLOTS: CoverSlot[] = [{ width: 56, height: 70, unit: 'px' }];
const GRID_SLOTS: CoverSlot[] = [
  { media: '(max-width: 767px)', width: 50, height: 62.5 },
  { media: '(max-width: 1279px)', width: 34, height: 42.5 },
  { media: '(max-width: 1679px)', width: 22, height: 27.5 },
  { width: 18, height: 22.5 },
];

const VALID_STATUS: ListFilterStatus[] = ['all', 'published', 'draft', 'scheduled', 'review'];

const isLive = (r: ListRow) => r.status === 'published' || r.status === 'changed';
const pad = (n: number) => String(n).padStart(2, '0');

export function ContentList(props: ContentListProps) {
  const { type, header, filter } = props;
  const router = useRouter();
  const toast = useToast();
  const user = useAdminUser();
  const list = useListState<ListFilterStatus>({ pageSize: LIST_PAGE_SIZE });

  const [rows, setRows] = useState(props.initial);
  const [trashCount, setTrashCount] = useState(props.trashCount);
  const [syncedInitial, setSyncedInitial] = useState(props.initial);
  const [selected, setSelected] = useState<string[]>([]);
  const [failures, setFailures] = useState<BulkResult['failed']>([]);
  const [sorting, setSorting] = useState(false);
  const [view, setView] = useState<'grid' | 'list'>('list');
  const [filterValue, setFilterValue] = useState('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [trashTarget, setTrashTarget] = useState<ListRow | null>(null);

  // router.refresh() delivers new props: they replace the optimistic copy.
  if (syncedInitial !== props.initial) {
    setSyncedInitial(props.initial);
    setRows(props.initial);
    setTrashCount(props.trashCount);
  }

  const editCreate = user.can(props.createCap);
  const seo = type === 'seoOverride';
  const canPublish = user.can('content.publish') && (!seo || user.can('seo.edit'));
  const canUnpublish = user.can('content.unpublish') && (!seo || user.can('seo.edit'));
  const canTrash = user.can('content.trash');
  const canBulk = canPublish || canUnpublish || canTrash;
  // "İnceleme bekleyen" is for the roles that can resolve a request (editors+).
  const status: ListFilterStatus =
    VALID_STATUS.includes(list.status) && (list.status !== 'review' || canPublish) ? list.status : 'all';

  const filteredByExtra = useMemo(
    () => (filter && filterValue !== 'all' ? rows.filter((r) => filter.match(r, filterValue)) : rows),
    [rows, filter, filterValue],
  );
  const counts = useMemo(() => ({ ...countByStatus(rows), review: countReview(rows) }), [rows]);
  const matched = useMemo(() => filterRows(filteredByExtra, { status, q: list.q }), [filteredByExtra, status, list.q]);
  const page = useMemo(() => paginate(matched, list.page, LIST_PAGE_SIZE), [matched, list.page]);

  const sortAvailable = Boolean(props.reorder) && user.can('content.reorder') && rows.length > 1;
  const sortAllowedNow = sortAvailable && status === 'all' && !list.q && filterValue === 'all';
  const sortActive = sorting && sortAllowedNow;
  const showGrid = props.allowGrid === true && view === 'grid';

  const tabs: StatusTab<ListFilterStatus>[] = [
    { value: 'all', label: STATUS_TAB_LABELS.all, count: counts.all },
    { value: 'published', label: STATUS_TAB_LABELS.published, count: counts.published },
    { value: 'draft', label: STATUS_TAB_LABELS.draft, count: counts.draft },
    { value: 'scheduled', label: STATUS_TAB_LABELS.scheduled, count: counts.scheduled },
  ];
  if (canPublish && (counts.review > 0 || status === 'review')) {
    tabs.push({ value: 'review', label: REVIEW_TAB_LABEL, count: counts.review });
  }
  if (user.can('trash.view')) {
    tabs.push({ value: 'trash', label: STATUS_TAB_LABELS.trash, count: trashCount, href: `/admin/trash?type=${type}` });
  }

  /* ── optimistic updates ─────────────────────────────────────────────── */
  const patchRows = (ids: string[], mode: 'publish' | 'unpublish' | 'trash') => {
    const set = new Set(ids);
    if (mode === 'trash') {
      setRows((cur) => cur.filter((r) => !set.has(r.id)));
      setTrashCount((n) => n + ids.length);
    } else {
      const next = mode === 'publish' ? 'published' : 'draft';
      // Publishing closes an open review request (publishDocument clears it on the server).
      setRows((cur) =>
        cur.map((r) => (set.has(r.id) ? { ...r, status: next, ...(mode === 'publish' ? { review: undefined } : {}) } : r)),
      );
    }
    setSelected((cur) => cur.filter((id) => !set.has(id)));
  };

  /* ── bulk ───────────────────────────────────────────────────────────── */
  const runBulk = (mode: 'publish' | 'unpublish' | 'trash', done: string) => async () => {
    const ids = selected;
    const fn = mode === 'publish' ? bulkPublish : mode === 'unpublish' ? bulkUnpublish : bulkTrash;
    let res: BulkResult;
    try {
      res = await fn(type, ids);
    } catch {
      toast.error('İşlem tamamlanamadı. Bağlantıyı kontrol edip tekrar deneyin.');
      return;
    }
    setFailures(res.failed);
    if (res.done.length > 0) {
      patchRows(res.done, mode);
      toast.success(`${res.done.length} öğe ${done}`);
      router.refresh();
    }
    if (res.failed.length > 0) toast.error(`${res.failed.length} öğe işlenemedi`);
  };

  const bulkActions: BulkAction[] = [];
  if (canPublish) bulkActions.push({ label: 'Yayınla', variant: 'primary', onRun: runBulk('publish', 'yayınlandı') });
  if (canUnpublish) {
    bulkActions.push({
      label: 'Yayından kaldır',
      variant: 'secondary',
      onRun: runBulk('unpublish', 'yayından kaldırıldı'),
      confirm: {
        title: 'Yayından kaldırılsın mı?',
        body: 'Seçilen öğeler siteden kalkar, taslak olarak durur.',
        confirmLabel: 'Yayından kaldır',
      },
    });
  }
  if (canTrash) {
    bulkActions.push({
      label: 'Çöpe taşı',
      variant: 'danger',
      onRun: runBulk('trash', 'çöpe taşındı'),
      confirm: { title: 'Çöpe taşınsın mı?', body: '30 gün içinde geri yüklenebilir.', confirmLabel: 'Çöpe taşı' },
    });
  }

  /* ── single-row actions ─────────────────────────────────────────────── */
  const unpublishRow = async (row: ListRow) => {
    setBusyId(row.id);
    try {
      const res = await props.unpublish(row.id);
      if (!res.ok) {
        toast.error(res.error ?? 'Yayından kaldırılamadı.');
        return;
      }
      patchRows([row.id], 'unpublish');
      toast.success('Yayından kaldırıldı');
      router.refresh();
    } catch {
      toast.error('İşlem tamamlanamadı.');
    } finally {
      setBusyId(null);
    }
  };

  const confirmTrash = async () => {
    const row = trashTarget;
    if (!row) return;
    setBusyId(row.id);
    try {
      const res = await props.trash(row.id);
      if (!res.ok) {
        toast.error(res.error ?? 'Çöpe taşınamadı.');
        return;
      }
      patchRows([row.id], 'trash');
      toast.success('Çöpe taşındı');
      router.refresh();
    } catch {
      toast.error('İşlem tamamlanamadı.');
    } finally {
      setBusyId(null);
      setTrashTarget(null);
    }
  };

  const rowActions = (row: ListRow): RowAction[] => {
    const actions: RowAction[] = [{ label: 'Düzenle', href: adminHrefFor(type, row.id) }];
    // Rows with a draft open the draft preview (Next draft mode); published-only rows the live page.
    const preview =
      row.status === 'published' ? publicHrefFor(type, row.slug) : previewRouteHref({ docRef: { id: row.id, type } });
    if (preview) actions.push({ label: 'Önizle', href: preview, external: true });
    if (user.can('revisions.view')) actions.push({ label: 'Geçmiş', href: adminRevisionsHref(row.id, type) });
    if (user.can('schedule.manage')) actions.push({ label: 'Planla', href: adminScheduleHref(row.id, type) });
    if (canUnpublish && isLive(row)) {
      actions.push({ label: 'Yayından kaldır', onSelect: () => void unpublishRow(row), disabled: busyId === row.id });
    }
    if (canTrash) {
      actions.push({ label: 'Çöpe taşı', variant: 'danger', onSelect: () => setTrashTarget(row), disabled: busyId === row.id });
    }
    return actions;
  };

  /* ── reorder ────────────────────────────────────────────────────────── */
  const onReorder = async (next: ListRow[], moved: { id: string; rank?: string }) => {
    if (!moved.rank || !props.reorder) return;
    const res = await props.reorder(moved.id, moved.rank);
    if (!res.ok) {
      toast.error(res.error ?? 'Sıralama kaydedilemedi.');
      throw new Error(res.error);
    }
    setRows(next.map((r) => (r.id === moved.id ? { ...r, orderRank: moved.rank! } : r)));
  };

  /* ── renderers ──────────────────────────────────────────────────────── */
  const statusCell = (r: ListRow) => (
    <span className="a-lists__status">
      <StatusBadge status={r.status} />
      {r.scheduled ? <span className="a-lists__sched a-mono">{scheduleLabel(r.scheduled)}</span> : null}
      {r.review && canPublish ? (
        <span className="a-lists__sched a-mono" title={r.review.note ? `${r.review.name}: ${r.review.note}` : r.review.name}>
          İnceleme bekliyor · {r.review.name}
        </span>
      ) : null}
    </span>
  );

  const columns: ListColumn<ListRow>[] = [
    {
      key: 'title',
      header: 'Başlık',
      render: (r) => (
        <span className="a-lists__cell">
          {type !== 'seoOverride' ? (
            <span className="a-workrow__thumb" aria-hidden="true">
              {r.thumb ? <Image src={r.thumb} alt="" fill sizes={coverSizes(r.thumb, ROW_SLOTS)} className="a-cover" /> : null}
            </span>
          ) : null}
          <span className="a-lists__text">
            <Link href={adminHrefFor(type, r.id)} className="a-lists__title">
              {r.label}
            </Link>
            {r.sub ? <span className="a-lists__sub">{r.sub}</span> : null}
          </span>
        </span>
      ),
    },
    { key: 'status', header: 'Durum', width: '11rem', render: statusCell },
    {
      key: 'updated',
      header: 'Güncellendi',
      width: '9rem',
      mono: true,
      render: (r) => (r.updatedAt ? <RelativeTime iso={r.updatedAt} /> : <span className="a-faint">—</span>),
    },
  ];

  const renderSortGrid = (r: ListRow, c: SortableItemControls) => (
    <article className={`a-workcard ${c.isDragging ? 'is-dragging' : ''}`}>
      <Link href={adminHrefFor(type, r.id)} className="a-workcard__media" aria-label={`${r.label} düzenle`}>
        {r.thumb ? (
          <Image src={r.thumb} alt="" fill sizes={coverSizes(r.thumb, GRID_SLOTS)} className="a-cover" />
        ) : (
          <span className="a-workcard__noimg">
            <Icon name="image" /> Görsel yok
          </span>
        )}
        <span className="a-tile__index a-mono">{pad(c.index + 1)}</span>
      </Link>
      <div className="a-workcard__body">
        <div className="a-workcard__text">
          <p className="a-workcard__brand">{r.label}</p>
          {r.sub ? <p className="a-workcard__meta">{r.sub}</p> : null}
          <StatusBadge status={r.status} />
        </div>
        {!c.disabled ? <OrderControls name={r.label} c={c} /> : null}
      </div>
    </article>
  );

  const renderSortRow = (r: ListRow, c: SortableItemControls) => (
    <div className={`a-workrow ${c.isDragging ? 'is-dragging' : ''}`}>
      <span className="a-mono a-faint a-workrow__n">{pad(c.index + 1)}</span>
      <span className="a-workrow__thumb">
        {r.thumb ? <Image src={r.thumb} alt="" fill sizes={coverSizes(r.thumb, ROW_SLOTS)} className="a-cover" /> : null}
      </span>
      <Link href={adminHrefFor(type, r.id)} className="a-workrow__main">
        <span className="a-workcard__brand">{r.label}</span>
        {r.sub ? <span className="a-workcard__meta">{r.sub}</span> : null}
      </Link>
      <span className="a-mono a-faint a-workrow__count">{r.imageCount ?? 0} görsel</span>
      <StatusBadge status={r.status} />
      {!c.disabled ? <OrderControls name={r.label} c={c} /> : null}
    </div>
  );

  const header_ = (
    <PageHeader
      index={header.index}
      title={header.title}
      intro={header.intro}
      actions={
        editCreate ? (
          <ButtonLink href={props.newHref} icon="plus" variant="primary">
            {props.newLabel}
          </ButtonLink>
        ) : undefined
      }
    />
  );

  if (rows.length === 0 && trashCount === 0) {
    return (
      <div className="a-page">
        {header_}
        <EmptyState
          title={props.empty.title}
          action={
            editCreate ? (
              <ButtonLink href={props.newHref} icon="plus" variant="primary">
                {props.empty.action}
              </ButtonLink>
            ) : undefined
          }
        >
          {props.empty.body}
        </EmptyState>
      </div>
    );
  }

  const filtered = status !== 'all' || Boolean(list.q) || filterValue !== 'all';
  const emptyText = (
    <>
      Sonuç yok — aramayı temizleyin.{' '}
      {filtered ? (
        <button
          type="button"
          className="a-link"
          onClick={() => {
            setFilterValue('all');
            list.reset();
          }}
        >
          Filtreleri sıfırla
        </button>
      ) : null}
    </>
  );

  return (
    <div className="a-page">
      {header_}
      <div className="a-stack-lg">
        <StatusTabs tabs={tabs} value={status} onChange={(v) => v !== 'trash' && list.setStatus(v)} />

        <div className="a-lists__bar" role="search">
          <SearchInput value={list.q} onChange={list.setQ} label={props.searchLabel} placeholder={props.searchPlaceholder} />
          {filter ? (
            <div className="a-segmented" role="radiogroup" aria-label={filter.label}>
              {[{ value: 'all', label: 'Tümü' }, ...filter.options].map((opt) => (
                <label key={opt.value} className={`a-segmented__opt ${filterValue === opt.value ? 'is-on' : ''}`}>
                  <input
                    type="radio"
                    name={`${type}-filter`}
                    value={opt.value}
                    checked={filterValue === opt.value}
                    onChange={() => {
                      setFilterValue(opt.value);
                      list.setPage(1);
                    }}
                  />
                  {opt.label}
                </label>
              ))}
            </div>
          ) : null}
          {props.allowGrid ? (
            <div className="a-segmented" role="radiogroup" aria-label="Görünüm">
              {(['list', 'grid'] as const).map((v) => (
                <label
                  key={v}
                  className={`a-segmented__opt ${view === v ? 'is-on' : ''}`}
                  title={v === 'grid' ? 'Kapak ızgarası' : 'Liste'}
                >
                  <input type="radio" name={`${type}-view`} value={v} checked={view === v} onChange={() => setView(v)} />
                  <Icon name={v} size={16} />
                  <span className="a-sr">{v === 'grid' ? 'Kapak ızgarası' : 'Liste'}</span>
                </label>
              ))}
            </div>
          ) : null}
          {sortAvailable ? (
            <Button
              size="sm"
              variant={sortActive ? 'primary' : 'secondary'}
              icon="drag"
              aria-pressed={sortActive}
              disabled={!sortAllowedNow}
              title={sortAllowedNow ? undefined : 'Sıralamak için Tümü sekmesini açın ve aramayı ya da filtreyi temizleyin.'}
              onClick={() => {
                setSorting((v) => !v);
                setSelected([]);
              }}
            >
              {sortActive ? 'Sıralamayı bitir' : 'Sırala'}
            </Button>
          ) : null}
          <span className="a-lists__count a-mono">
            {pad(matched.length)} / {pad(rows.length)}
          </span>
        </div>

        {sortActive ? (
          <p className="a-hint">
            Sıralama modu: sürükleyin ya da oklarla taşıyın, değişiklik hemen yayına girer. Seçim ve sayfalama kapalı.
          </p>
        ) : sortAvailable && !sortAllowedNow ? (
          <p className="a-hint">Sıralama yalnızca Tümü sekmesinde, arama ve filtre kapalıyken açılır.</p>
        ) : null}

        {failures.length > 0 ? (
          <div className="a-lists__failures" role="alert">
            <div className="a-lists__failures-head">
              <p className="a-lists__failures-title">{failures.length} öğe işlenemedi</p>
              <Button size="sm" variant="ghost" onClick={() => setFailures([])}>
                Kapat
              </Button>
            </div>
            <ul>
              {failures.map((f, i) => (
                <li key={`${f.id}-${i}`}>
                  <strong>{f.label}</strong> — <span>{f.error}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {sortActive ? (
          <SortableList
            key={showGrid ? 'grid' : 'list'}
            label={props.sortLabel}
            items={rows}
            getId={(r) => r.id}
            getRank={(r) => r.orderRank}
            onReorder={onReorder}
            layout={showGrid ? 'grid' : 'list'}
            className={showGrid ? 'a-worksgrid' : 'a-workslist'}
            renderItem={showGrid ? renderSortGrid : renderSortRow}
          />
        ) : showGrid ? (
          page.rows.length === 0 ? (
            <EmptyState title="Sonuç yok">{emptyText}</EmptyState>
          ) : (
            <ul className="a-worksgrid" aria-label={props.sortLabel}>
              {page.rows.map((r) => (
                <li key={r.id}>
                  <article className="a-workcard">
                    <Link href={adminHrefFor(type, r.id)} className="a-workcard__media" aria-label={`${r.label} düzenle`}>
                      {r.thumb ? (
                        <Image src={r.thumb} alt="" fill sizes={coverSizes(r.thumb, GRID_SLOTS)} className="a-cover" />
                      ) : (
                        <span className="a-workcard__noimg">
                          <Icon name="image" /> Görsel yok
                        </span>
                      )}
                    </Link>
                    <div className="a-workcard__body">
                      <div className="a-workcard__text">
                        <p className="a-workcard__brand">{r.label}</p>
                        {r.sub ? <p className="a-workcard__meta">{r.sub}</p> : null}
                        {statusCell(r)}
                      </div>
                    </div>
                  </article>
                </li>
              ))}
            </ul>
          )
        ) : (
          <ListTable
            caption={props.sortLabel}
            rows={page.rows}
            columns={columns}
            getId={(r) => r.id}
            getLabel={(r) => r.label}
            selectable={canBulk}
            selected={selected}
            onSelectedChange={setSelected}
            rowActions={rowActions}
            empty={emptyText}
          />
        )}

        {sortActive ? null : <Pagination page={page.page} pageCount={page.pageCount} onPage={list.setPage} />}
      </div>

      {canBulk && !sortActive && !showGrid ? (
        <BulkBar count={selected.length} actions={bulkActions} onClear={() => setSelected([])} />
      ) : null}

      <ConfirmDialog
        open={trashTarget !== null}
        title="Çöpe taşınsın mı?"
        confirmLabel="Çöpe taşı"
        busy={busyId !== null}
        onConfirm={() => void confirmTrash()}
        onCancel={() => setTrashTarget(null)}
      >
        {trashTarget ? `${trashTarget.label}: 30 gün içinde geri yüklenebilir.` : null}
      </ConfirmDialog>
      {props.after}
    </div>
  );
}
