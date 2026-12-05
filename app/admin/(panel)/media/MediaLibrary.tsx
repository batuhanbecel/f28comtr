'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';

import Image from '@/components/Image';
import {
  MEDIA_FILTER_LABELS,
  MEDIA_FILTERS,
  MEDIA_PAGE_SIZE,
  MEDIA_SORT_LABELS,
  MEDIA_SORTS,
  formatBytes,
  isMediaFilter,
  isMediaSort,
  type MediaFilter,
  type MediaPage,
  type MediaRow,
  type MediaSort,
} from '@/lib/admin/media.shared';
import type { ActionResult } from '@/lib/admin/types';

import { BulkBar } from '../../_ui/BulkBar';
import { Button } from '../../_ui/Button';
import { EmptyState } from '../../_ui/EmptyState';
import { ErrorState } from '../../_ui/ErrorState';
import { Icon } from '../../_ui/Icon';
import { ListTable, type ListColumn } from '../../_ui/ListTable';
import { Pagination } from '../../_ui/Pagination';
import { RelativeTime } from '../../_ui/RelativeTime';
import { SearchInput } from '../../_ui/SearchInput';
import { Skeleton } from '../../_ui/Skeleton';
import { StatusTabs } from '../../_ui/StatusTabs';
import { useToast } from '../../_ui/Toast';
import { rejectReason, runPool, UPLOAD_CONCURRENCY, uploadImageFile } from '../../_ui/upload';
import { useAdminUser } from '../../_ui/useAdminUser';
import { useListState } from '../../_ui/useListState';
import { bulkDeleteMediaAction, listMediaAction } from './actions';
import './media.css';

const THUMB_SIZES = '(max-width: 767px) 50vw, 200px';
const THUMB_SMALL = '48px';

type View = 'grid' | 'list';
interface Loaded {
  key: string;
  res: ActionResult<MediaPage>;
}
interface Selection {
  key: string;
  ids: string[];
}
interface Progress {
  id: number;
  name: string;
  fraction: number;
}

const usesLabel = (n: number | undefined) => (!n ? 'Kullanılmıyor' : `${n} yerde`);

export function MediaLibrary() {
  return (
    <Suspense fallback={<MediaSkeleton />}>
      <Library />
    </Suspense>
  );
}

function MediaSkeleton() {
  return (
    <ul className="a-media-grid" aria-busy="true" aria-label="Yükleniyor">
      {Array.from({ length: 12 }, (_, i) => (
        <li key={i} className="a-media-skel">
          <Skeleton height="100%" />
        </li>
      ))}
    </ul>
  );
}

function Library() {
  const toast = useToast();
  const user = useAdminUser();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const list = useListState<MediaFilter>({ pageSize: MEDIA_PAGE_SIZE });
  const { q, status: rawStatus, page } = list;
  const filter: MediaFilter = isMediaFilter(rawStatus) ? rawStatus : 'all';
  const rawSort = params.get('sort');
  const sort: MediaSort = isMediaSort(rawSort) ? rawSort : 'new';
  const view: View = params.get('view') === 'list' ? 'list' : 'grid';

  const canUpload = user.can('media.upload');
  const canDelete = user.can('media.delete');

  const [reload, setReload] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [fresh, setFresh] = useState<MediaRow[]>([]);
  const [selection, setSelection] = useState<Selection>({ key: '', ids: [] });
  const [progress, setProgress] = useState<Progress[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const baseKey = `${q}|${filter}|${sort}|${page}`;
  const key = `${baseKey}|${reload}`;
  const loading = !loaded || loaded.key !== key;
  const selected = selection.key === baseKey ? selection.ids : [];

  useEffect(() => {
    let cancelled = false;
    (async () => {
      let res: ActionResult<MediaPage>;
      try {
        res = await listMediaAction({ q, filter, sort, page });
      } catch {
        res = { ok: false, error: 'Sunucuya ulaşılamadı.' };
      }
      if (!cancelled) setLoaded({ key, res });
    })();
    return () => {
      cancelled = true;
    };
  }, [q, filter, sort, page, key]);

  const setParam = useCallback(
    (name: string, value: string | null) => {
      const next = new URLSearchParams(params.toString());
      if (value === null || value === '') next.delete(name);
      else next.set(name, value);
      if (name !== 'view') next.delete('page');
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [params, pathname, router],
  );

  const fetched = loaded && !loading && loaded.res.ok ? loaded.res.data : null;
  // Fresh uploads show first while the list is the plain newest-first view.
  const showFresh = page === 1 && !q && sort === 'new';
  const fetchedIds = new Set(fetched?.rows.map((r) => r.id));
  const rows: MediaRow[] = fetched
    ? [...(showFresh ? fresh.filter((r) => !fetchedIds.has(r.id)) : []), ...fetched.rows]
    : [];

  async function uploadFiles(input: FileList | File[]) {
    if (!canUpload) return;
    const files: File[] = [];
    for (const file of Array.from(input)) {
      const problem = rejectReason(file);
      if (problem) toast.error(problem);
      else files.push(file);
    }
    if (files.length === 0) return;
    setProgress(files.map((f, i) => ({ id: i, name: f.name, fraction: 0 })));
    let ok = 0;
    await runPool(files, UPLOAD_CONCURRENCY, async (file, i) => {
      try {
        const asset = await uploadImageFile(file, (fraction) =>
          setProgress((p) => p.map((x) => (x.id === i ? { ...x, fraction } : x))),
        );
        ok++;
        const row: MediaRow = {
          id: asset.assetId,
          url: asset.url,
          filename: file.name,
          width: asset.width ?? 0,
          height: asset.height ?? 0,
          size: file.size,
          mimeType: file.type,
          createdAt: new Date().toISOString(),
          uses: 0,
        };
        setFresh((list) => [row, ...list.filter((r) => r.id !== row.id)]);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : `${file.name}: yükleme başarısız.`);
      } finally {
        setProgress((p) => p.filter((x) => x.id !== i));
      }
    });
    if (ok > 0) toast.success(`${ok} görsel yüklendi.`);
  }

  const columns: ListColumn<MediaRow>[] = [
    {
      key: 'file',
      header: 'Görsel',
      render: (r) => (
        <Link href={`/admin/media/${encodeURIComponent(r.id)}`} className="a-media-listthumb">
          <span className="a-media-listthumb__img">
            <Image src={r.url} alt={r.altText || r.filename} fill sizes={THUMB_SMALL} loading="lazy" />
          </span>
          <span className="a-media-listthumb__name a-mono">{r.filename}</span>
        </Link>
      ),
    },
    { key: 'dim', header: 'Boyut', mono: true, width: '9rem', render: (r) => (r.width ? `${r.width} × ${r.height}` : '—') },
    { key: 'size', header: 'Dosya', mono: true, width: '7rem', render: (r) => formatBytes(r.size) },
    { key: 'uses', header: 'Kullanım', mono: true, width: '9rem', render: (r) => usesLabel(r.uses) },
    { key: 'date', header: 'Yüklenme', width: '9rem', render: (r) => <RelativeTime iso={r.createdAt} /> },
  ];

  const clearSelection = () => setSelection({ key: baseKey, ids: [] });

  const total = fetched?.total ?? 0;

  return (
    <div>
      {canUpload ? (
        <div
          className={`a-drop ${dragOver ? 'is-over' : ''}`}
          onDragOver={(e) => {
            if (!e.dataTransfer.types.includes('Files')) return;
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            if (!e.dataTransfer.files.length) return;
            e.preventDefault();
            setDragOver(false);
            void uploadFiles(e.dataTransfer.files);
          }}
        >
          <Icon name="upload" size={22} />
          <p>Görselleri buraya bırakın</p>
          <Button variant="secondary" icon="upload" onClick={() => inputRef.current?.click()}>
            Görsel yükle
          </Button>
          <p className="a-hint">JPG, PNG, WebP, AVIF · dosya başına en fazla 40 MB · aynı anda 3 yükleme</p>
          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            multiple
            hidden
            aria-label="Görsel yükle"
            onChange={(e) => {
              if (e.target.files) void uploadFiles(e.target.files);
              e.target.value = '';
            }}
          />
        </div>
      ) : null}
      {progress.length > 0 ? (
        <ul className="a-media-progress a-mono" aria-live="polite">
          {progress.map((p) => (
            <li key={p.id}>
              <span>{p.name}</span>
              <span>%{Math.round(p.fraction * 100)}</span>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="a-media-toolbar">
        <SearchInput value={q} onChange={list.setQ} label="Görsel ara" placeholder="Dosya adı, başlık veya alt metin" />
        <div className="a-media-toolbar__end">
          <label className="a-media-sort">
            <span className="a-label">Sırala</span>
            <select className="a-input" value={sort} onChange={(e) => setParam('sort', e.target.value === 'new' ? null : e.target.value)}>
              {MEDIA_SORTS.map((s) => (
                <option key={s} value={s}>
                  {MEDIA_SORT_LABELS[s]}
                </option>
              ))}
            </select>
          </label>
          <div className="a-media-view" role="group" aria-label="Görünüm">
            <button type="button" aria-pressed={view === 'grid'} aria-label="Izgara" title="Izgara" onClick={() => setParam('view', null)}>
              <Icon name="grid" />
            </button>
            <button type="button" aria-pressed={view === 'list'} aria-label="Liste" title="Liste" onClick={() => setParam('view', 'list')}>
              <Icon name="list" />
            </button>
          </div>
        </div>
      </div>
      <StatusTabs
        tabs={MEDIA_FILTERS.map((f) => ({ value: f, label: MEDIA_FILTER_LABELS[f] }))}
        value={filter}
        onChange={list.setStatus}
        label="Görselleri filtrele"
      />

      {fetched ? (
        <p className="a-media-count a-mono" aria-live="polite">
          {total} görsel
        </p>
      ) : null}

      {loaded && !loading && !loaded.res.ok ? (
        <ErrorState title="Görseller yüklenemedi" detail={loaded.res.error} retry={() => setReload((n) => n + 1)} />
      ) : loading ? (
        view === 'list' ? (
          <ListTable<MediaRow> rows={[]} columns={columns} getId={(r) => r.id} loading caption="Görseller" />
        ) : (
          <MediaSkeleton />
        )
      ) : rows.length === 0 ? (
        <EmptyState title="Görsel yok">
          {q || filter !== 'all' ? 'Bu arama veya filtreyle eşleşen görsel bulunamadı.' : 'Yukarıdan görsel yükleyerek başlayın.'}
        </EmptyState>
      ) : view === 'list' ? (
        <ListTable<MediaRow>
          rows={rows}
          columns={columns}
          getId={(r) => r.id}
          getLabel={(r) => r.title || r.filename}
          selectable={canDelete}
          selected={selected}
          onSelectedChange={(ids) => setSelection({ key: baseKey, ids })}
          rowActions={(r) => [
            { label: 'Düzenle', href: `/admin/media/${encodeURIComponent(r.id)}` },
            { label: 'Görüntüle', href: r.url, external: true },
          ]}
          caption="Görseller"
        />
      ) : (
        <ul className="a-media-grid">
          {rows.map((r) => {
            const on = selected.includes(r.id);
            return (
              <li key={r.id} className={`a-media-tile ${on ? 'is-selected' : ''}`}>
                <Link href={`/admin/media/${encodeURIComponent(r.id)}`} className="a-media-tile__thumb" aria-label={`${r.filename} — düzenle`}>
                  <Image src={r.url} alt={r.altText || r.filename} fill sizes={THUMB_SIZES} loading="lazy" />
                </Link>
                {canDelete ? (
                  <label className="a-check a-media-tile__check">
                    <input
                      type="checkbox"
                      checked={on}
                      aria-label={`${r.filename} seç`}
                      onChange={() =>
                        setSelection({ key: baseKey, ids: on ? selected.filter((x) => x !== r.id) : [...selected, r.id] })
                      }
                    />
                  </label>
                ) : null}
                <div className="a-media-tile__meta a-mono">
                  <span className="a-media-tile__name" title={r.filename}>
                    {r.filename}
                  </span>
                  <span className={`a-media-tile__uses ${r.uses ? '' : 'is-unused'}`}>{usesLabel(r.uses)}</span>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {fetched ? <Pagination page={page} pageCount={fetched.pageCount} onPage={list.setPage} /> : null}

      {canDelete ? (
        <BulkBar
          count={selected.length}
          onClear={clearSelection}
          actions={[
            {
              label: 'Kullanılmayanları sil',
              variant: 'danger',
              confirm: {
                title: 'Görseller silinsin mi?',
                body: `Seçili ${selected.length} görsel kalıcı olarak silinir. Geri alınamaz.`,
                confirmLabel: 'Kalıcı sil',
              },
              onRun: async () => {
                const res = await bulkDeleteMediaAction(selected);
                if (res.error) {
                  toast.error(res.error);
                  return;
                }
                const gone = new Set(res.done);
                setFresh((list) => list.filter((r) => !gone.has(r.id)));
                if (res.done.length) toast.success(`${res.done.length} görsel silindi.`);
                if (res.failed.length) {
                  toast.error(`${res.failed.length} görsel silinemedi: ${res.failed[0].error}`);
                }
                clearSelection();
                setReload((n) => n + 1);
              },
            },
          ]}
        />
      ) : null}
    </div>
  );
}
