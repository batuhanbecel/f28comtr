'use client';

import { useCallback, useMemo, useRef, useState } from 'react';

import Image from '@/components/Image';
import { PORTFOLIO_MAX_BULK, type PortfolioItem, type PortfolioTag } from '@/lib/admin/aiPortfolio.shared';
import { assetUrl } from '@/lib/admin/image';
import { coverSizes } from '@/lib/imageSizes';

import { Button } from '../../_ui/Button';
import { ConfirmDialog } from '../../_ui/ConfirmDialog';
import { EmptyState } from '../../_ui/EmptyState';
import { Icon } from '../../_ui/Icon';
import { SortableList, type SortableItemControls } from '../../_ui/SortableList';
import { useToast } from '../../_ui/Toast';
import { rejectReason, runPool, UPLOAD_CONCURRENCY, uploadImageFile } from '../../_ui/upload';
import { StatusBadge } from '../../_ui/StatusBadge';
import { useAdminUser } from '../../_ui/AdminUserContext';
import {
  bulkTagAction,
  createPortfolioItemsAction,
  createTagAction,
  deletePortfolioItemsAction,
  publishPortfolioDraftsAction,
  scenePortfolioUsage,
  setPortfolioOrder,
} from './actions';
import './portfolio.css';
import { TagManager } from './TagManager';

/** Tiles are 4:5 object-cover, never wider than 300px (150px min column, auto-fill). */
const TILE_SLOTS = [{ width: 300, height: 375, unit: 'px' as const }];
const UPLOAD_BATCH = 40;

type Filter = 'all' | 'none' | string;

export function AiPortfolioDesk({ initialItems, initialTags }: { initialItems: PortfolioItem[]; initialTags: PortfolioTag[] }) {
  const toast = useToast();
  const { can } = useAdminUser();
  const canPublish = can('content.publish');
  const canTrash = can('content.trash');
  const [items, setItems] = useState(initialItems);
  const [tags, setTags] = useState(initialTags);
  const [filter, setFilter] = useState<Filter>('all');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [popOpen, setPopOpen] = useState(false);
  const [manage, setManage] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [sceneUsage, setSceneUsage] = useState(0);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const lastClicked = useRef<string | null>(null);

  const tagById = useMemo(() => new Map(tags.map((t) => [t._id, t])), [tags]);
  const visible = useMemo(
    () =>
      items.filter((i) => (filter === 'all' ? true : filter === 'none' ? i.tagIds.length === 0 : i.tagIds.includes(filter))),
    [items, filter],
  );
  const filtered = filter !== 'all';
  const uploadTag = filter !== 'all' && filter !== 'none' ? tagById.get(filter) : undefined;

  /* ── selection ─────────────────────────────────────────────────────── */
  const toggle = (id: string, shift: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (shift && lastClicked.current) {
        const a = visible.findIndex((i) => i._id === lastClicked.current);
        const b = visible.findIndex((i) => i._id === id);
        if (a >= 0 && b >= 0) {
          const [from, to] = a < b ? [a, b] : [b, a];
          for (let k = from; k <= to; k++) next.add(visible[k]._id);
          return next;
        }
      }
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    lastClicked.current = id;
  };
  const selectAllVisible = () => setSelected(new Set(visible.map((i) => i._id)));
  const clearSelection = () => {
    setSelected(new Set());
    setPopOpen(false);
  };

  /* ── upload ────────────────────────────────────────────────────────── */
  const addFiles = useCallback(
    async (list: FileList | File[]) => {
      const accepted: File[] = [];
      for (const f of Array.from(list)) {
        const reason = rejectReason(f);
        if (reason) toast.error(reason);
        else accepted.push(f);
      }
      if (accepted.length === 0) return;
      setProgress({ done: 0, total: accepted.length });
      let done = 0;
      const results = await runPool(accepted, UPLOAD_CONCURRENCY, async (file) => {
        try {
          return await uploadImageFile(file);
        } finally {
          done += 1;
          setProgress({ done, total: accepted.length });
        }
      });
      const assetIds: string[] = [];
      for (const r of results) {
        if (r.status === 'fulfilled') assetIds.push(r.value.assetId);
        else toast.error(r.reason instanceof Error ? r.reason.message : 'Yükleme başarısız.');
      }
      const tagIds = uploadTag ? [uploadTag._id] : [];
      const created: PortfolioItem[] = [];
      // One document per image, created in batches (order kept: later batches go above earlier ones' neighbours).
      for (let i = 0; i < assetIds.length; i += UPLOAD_BATCH) {
        const res = await createPortfolioItemsAction(assetIds.slice(i, i + UPLOAD_BATCH), tagIds);
        if (res.ok) created.push(...res.data);
        else toast.error(res.error);
      }
      if (created.length) {
        // Server places each batch above the previous list top: show batches newest-first.
        const batches: PortfolioItem[][] = [];
        for (let i = 0; i < created.length; i += UPLOAD_BATCH) batches.push(created.slice(i, i + UPLOAD_BATCH));
        setItems((prev) => [...batches.reverse().flat(), ...prev]);
        if (uploadTag) setTags((t) => t.map((x) => (x._id === uploadTag._id ? { ...x, count: x.count + created.length } : x)));
        toast.success(`${created.length} görsel eklendi${uploadTag ? ` · ${uploadTag.tr || uploadTag.en}` : ''}.`);
      }
      setProgress(null);
    },
    [toast, uploadTag],
  );

  /* ── reorder ───────────────────────────────────────────────────────── */
  const onReorder = async (next: PortfolioItem[], moved: { id: string; rank?: string }) => {
    if (!moved.rank) return;
    const res = await setPortfolioOrder(moved.id, moved.rank);
    if (!res.ok) {
      toast.error(res.error);
      throw new Error(res.error);
    }
    setItems(next.map((i) => (i._id === moved.id ? { ...i, orderRank: moved.rank! } : i)));
  };

  /* ── bulk tagging ──────────────────────────────────────────────────── */
  const selectedItems = items.filter((i) => selected.has(i._id));
  const tagState = (tagId: string): 'all' | 'some' | 'none' => {
    const n = selectedItems.filter((i) => i.tagIds.includes(tagId)).length;
    return n === 0 ? 'none' : n === selectedItems.length ? 'all' : 'some';
  };

  const applyTag = async (tagId: string) => {
    const state = tagState(tagId);
    const add = state === 'all' ? [] : [tagId];
    const remove = state === 'all' ? [tagId] : [];
    const ids = selectedItems.map((i) => i._id);
    setBusy(true);
    const res = await bulkTagAction(ids, add, remove);
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    setItems((prev) =>
      prev.map((i) =>
        selected.has(i._id)
          ? { ...i, tagIds: add.length ? (i.tagIds.includes(tagId) ? i.tagIds : [...i.tagIds, tagId]) : i.tagIds.filter((t) => t !== tagId) }
          : i,
      ),
    );
    setTags((prev) =>
      prev.map((t) => {
        if (t._id !== tagId) return t;
        const had = selectedItems.filter((i) => i.tagIds.includes(tagId)).length;
        return { ...t, count: add.length ? t.count + (selectedItems.length - had) : t.count - had };
      }),
    );
  };

  const createTagAndApply = async (en: string) => {
    const name = en.trim();
    if (!name) return;
    const created = await createTagAction(name, name);
    if (!created.ok) {
      toast.error(created.error);
      return;
    }
    setTags((prev) => [...prev, created.data].sort((a, b) => a.en.localeCompare(b.en)));
    const ids = selectedItems.map((i) => i._id);
    const res = await bulkTagAction(ids, [created.data._id], []);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    setItems((prev) => prev.map((i) => (selected.has(i._id) ? { ...i, tagIds: [...i.tagIds, created.data._id] } : i)));
    setTags((prev) => prev.map((t) => (t._id === created.data._id ? { ...t, count: ids.length } : t)));
    toast.success(`Etiket oluşturuldu ve ${ids.length} görsele eklendi.`);
  };

  const askDelete = async () => {
    setSceneUsage(0);
    setConfirmDelete(true);
    setSceneUsage(await scenePortfolioUsage(selectedItems.map((i) => i._id)));
  };

  const deleteSelected = async () => {
    const ids = selectedItems.map((i) => i._id);
    setBusy(true);
    const res = await deletePortfolioItemsAction(ids, true);
    setBusy(false);
    setConfirmDelete(false);
    const gone = new Set(res.done);
    if (gone.size > 0) {
      const removed = selectedItems.filter((i) => gone.has(i._id));
      setItems((prev) => prev.filter((i) => !gone.has(i._id)));
      setTags((prev) => prev.map((t) => ({ ...t, count: t.count - removed.filter((i) => i.tagIds.includes(t._id)).length })));
      setSelected((prev) => new Set([...prev].filter((id) => !gone.has(id))));
      toast.success(`${gone.size} görsel çöpe taşındı — 30 gün içinde Çöp Kutusu’ndan geri yüklenebilir.`);
    }
    if (res.failed.length > 0) toast.error(res.failed[0].error);
  };

  const selectedDrafts = selectedItems.filter((i) => i.status !== 'published');
  const publishSelected = async () => {
    const ids = selectedDrafts.map((i) => i._id);
    if (ids.length === 0) return;
    setBusy(true);
    const res = await publishPortfolioDraftsAction(ids);
    setBusy(false);
    const done = new Set(res.done);
    if (done.size > 0) {
      setItems((prev) => prev.map((i) => (done.has(i._id) ? { ...i, status: 'published' } : i)));
      toast.success(`${done.size} görsel yayınlandı.`);
    }
    if (res.failed.length > 0) toast.error(res.failed[0].error);
  };

  /* ── render ────────────────────────────────────────────────────────── */
  const renderTile = (item: PortfolioItem, c: SortableItemControls) => {
    const url = assetUrl(item.assetRef);
    const isOn = selected.has(item._id);
    const tagNames = item.tagIds.map((id) => tagById.get(id)).filter(Boolean).map((t) => t!.tr || t!.en);
    return (
      <div className={`ap-tile ${isOn ? 'is-selected' : ''} ${c.isDragging ? 'is-dragging' : ''}`}>
        <button
          type="button"
          className="ap-tile__media"
          aria-pressed={isOn}
          aria-label={`Görsel ${c.index + 1}${tagNames.length ? `, etiketler: ${tagNames.join(', ')}` : ''} — seç`}
          onClick={(e) => toggle(item._id, e.shiftKey)}
        >
          {url ? <Image src={url} alt="" fill sizes={coverSizes(url, TILE_SLOTS)} className="a-cover" /> : null}
          <span className="ap-tile__check">
            <Icon name="check" size={14} />
          </span>
        </button>
        {!c.disabled ? (
          <button type="button" className="a-iconbtn ap-tile__handle" aria-label={`Görsel ${c.index + 1}: sürükleyerek sırala`} {...c.handleProps}>
            <Icon name="drag" size={16} />
          </button>
        ) : null}
        <div className="ap-tile__foot">
          {item.status === 'draft' ? <StatusBadge status="draft" /> : null}
          <span className="ap-tile__tags">{tagNames.length ? tagNames.join(' · ') : <span className="a-faint">Etiketsiz</span>}</span>
          <span className="a-mono ap-tile__n">{String(c.index + 1).padStart(2, '0')}</span>
        </div>
      </div>
    );
  };

  const untagged = items.filter((i) => i.tagIds.length === 0).length;

  return (
    <div className="a-stack-lg">
      <div
        className={`ap-drop ${dragOver ? 'is-over' : ''}`}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('Files')) {
            e.preventDefault();
            setDragOver(true);
          }
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          if (e.dataTransfer.files.length) void addFiles(e.dataTransfer.files);
        }}
      >
        <Button variant="primary" icon="upload" onClick={() => fileRef.current?.click()} disabled={progress !== null}>
          Görsel yükle
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files?.length) void addFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <p className="a-muted" aria-live="polite">
          {progress
            ? `Yükleniyor ${progress.done}/${progress.total}…`
            : 'Birden çok görseli buraya bırakın — her görsel ayrı bir kayıt olur ve listenin başına eklenir.'}
          {!progress && uploadTag ? ` Yeni görseller “${uploadTag.tr || uploadTag.en}” etiketiyle eklenir.` : ''}
        </p>
        <span className="a-mono a-faint a-toolbar__count">{String(items.length).padStart(2, '0')} görsel</span>
      </div>

      <div className="a-toolbar">
        <div className="ap-chips" role="group" aria-label="Etikete göre filtrele">
          <button type="button" className="ap-chip" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
            Tümü <span className="a-mono">{items.length}</span>
          </button>
          {tags.map((t) => (
            <button key={t._id} type="button" className="ap-chip" aria-pressed={filter === t._id} onClick={() => setFilter(t._id)}>
              {t.tr || t.en} <span className="a-mono">{t.count}</span>
            </button>
          ))}
          <button type="button" className="ap-chip" aria-pressed={filter === 'none'} onClick={() => setFilter('none')}>
            Etiketsiz <span className="a-mono">{untagged}</span>
          </button>
        </div>
        <Button size="sm" variant="ghost" icon="list" onClick={() => setManage((m) => !m)} aria-expanded={manage}>
          Etiketleri yönet
        </Button>
      </div>

      {manage ? (
        <TagManager
          tags={tags}
          onChange={(next) => setTags(next)}
          onDeleted={(id) => {
            setItems((prev) => prev.map((i) => ({ ...i, tagIds: i.tagIds.filter((t) => t !== id) })));
            setFilter((f) => (f === id ? 'all' : f));
          }}
        />
      ) : null}

      {selected.size > 0 ? (
        <div className="ap-selbar" role="toolbar" aria-label="Seçili görseller">
          <span className="ap-selbar__count a-mono">{String(selected.size).padStart(2, '0')} seçili</span>
          <Button size="sm" variant="ghost" onClick={selectAllVisible} disabled={visible.length > PORTFOLIO_MAX_BULK}>
            Görünenlerin tümü ({visible.length})
          </Button>
          <div style={{ position: 'relative' }}>
            <Button size="sm" icon="list" onClick={() => setPopOpen((o) => !o)} aria-expanded={popOpen} disabled={busy}>
              Etiketle
            </Button>
            {popOpen ? (
              <TagPopover tags={tags} tagState={tagState} onToggle={(id) => void applyTag(id)} onCreate={(n) => void createTagAndApply(n)} onClose={() => setPopOpen(false)} />
            ) : null}
          </div>
          {canPublish && selectedDrafts.length > 0 ? (
            <Button size="sm" icon="check" onClick={() => void publishSelected()} disabled={busy}>
              Yayınla ({selectedDrafts.length})
            </Button>
          ) : null}
          {canTrash ? (
            <Button size="sm" variant="danger" icon="trash" onClick={() => void askDelete()} disabled={busy}>
              Çöpe taşı
            </Button>
          ) : null}
          <Button size="sm" variant="ghost" icon="close" iconOnly label="Seçimi temizle" onClick={clearSelection} />
        </div>
      ) : null}

      {filtered ? <p className="a-hint">Filtre açıkken sıralama kapalı — sıralamak için “Tümü”nü seçin.</p> : null}
      <p className="a-hint">Görsele tıklayarak seçin, Shift ile aralık seçin. Sıralamak için köşedeki tutamacı sürükleyin.</p>

      {visible.length === 0 ? (
        <EmptyState title={items.length === 0 ? 'Henüz portfolyo görseli yok' : 'Bu filtrede görsel yok'}>
          {items.length === 0 ? 'Yukarıdan görselleri yükleyin; /ai-powered/portfolio sayfasında görünürler.' : 'Başka bir etiket seçin ya da “Tümü”ne dönün.'}
        </EmptyState>
      ) : (
        <SortableList
          label="AI portfolyo görselleri"
          items={visible}
          getId={(i) => i._id}
          getRank={(i) => i.orderRank}
          onReorder={onReorder}
          layout="grid"
          disabled={filtered}
          className="ap-grid"
          renderItem={renderTile}
        />
      )}

      <ConfirmDialog
        open={confirmDelete}
        title={`${selected.size} görsel çöpe taşınsın mı?`}
        confirmLabel="Çöpe taşı"
        busy={busy}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => void deleteSelected()}
      >
        Görseller siteden kalkar ve 30 gün boyunca Çöp Kutusu’ndan geri yüklenebilir.
        {sceneUsage > 0 ? ` Anasayfa sahnesinde kullanılan ${sceneUsage} görsel oradan da çıkarılacak.` : ''}
      </ConfirmDialog>
    </div>
  );
}

function TagPopover({
  tags,
  tagState,
  onToggle,
  onCreate,
  onClose,
}: {
  tags: PortfolioTag[];
  tagState: (id: string) => 'all' | 'some' | 'none';
  onToggle: (id: string) => void;
  onCreate: (name: string) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState('');
  return (
    <div className="ap-pop" role="dialog" aria-label="Etiket ata" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      {tags.length === 0 ? <p className="a-hint">Henüz etiket yok — aşağıdan oluşturun.</p> : null}
      {tags.map((t) => {
        const s = tagState(t._id);
        return (
          <button key={t._id} type="button" className="ap-poprow" role="menuitemcheckbox" aria-checked={s === 'all' ? true : s === 'some' ? 'mixed' : false} onClick={() => onToggle(t._id)}>
            <span className={`ap-box is-${s}`}>{s === 'all' ? <Icon name="check" size={12} /> : null}</span>
            {t.tr || t.en}
            <span className="a-mono a-faint" style={{ marginLeft: 'auto' }}>
              {t.en !== t.tr && t.tr ? t.en : ''}
            </span>
          </button>
        );
      })}
      <form
        className="a-inputgroup"
        style={{ marginTop: '0.5rem' }}
        onSubmit={(e) => {
          e.preventDefault();
          onCreate(draft);
          setDraft('');
        }}
      >
        <input className="a-input" aria-label="Yeni etiket adı" placeholder="Yeni etiket (İngilizce)" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={80} />
        <Button type="submit" size="sm" icon="plus" disabled={!draft.trim()}>
          Oluştur
        </Button>
      </form>
    </div>
  );
}
