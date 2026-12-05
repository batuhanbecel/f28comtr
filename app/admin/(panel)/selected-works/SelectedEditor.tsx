'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import Image from '@/components/Image';
import type { PortfolioItem } from '@/lib/admin/aiPortfolio.shared';
import { assetUrl, randomKey } from '@/lib/admin/image';
import type { SelectedEditorData } from '@/lib/admin/selectedWorks';
import { SELECTED_KINDS, type SelectedWorkItem } from '@/lib/admin/selectedWorks.shared';
import type { AdminImage, ArtistOption } from '@/lib/admin/types';
import { toNameCase } from '@/lib/displayCase';
import { coverSizes } from '@/lib/imageSizes';

import { Button } from '../../_ui/Button';
import { EditorLayout, EditorSection } from '../../_ui/EditorLayout';
import { Icon } from '../../_ui/Icon';
import { ReferencePicker } from '../../_ui/ReferencePicker';
import { SortableList, type SortableItemControls } from '../../_ui/SortableList';
import { useToast } from '../../_ui/Toast';
import { rejectReason, uploadImageFile } from '../../_ui/upload';
import { useDocumentEditor } from '../../_ui/useDocumentEditor';
import { OrderControls } from '../artists/OrderControls';
import { discardSelectedList, loadArtistPortfolio, publishSelectedList, saveSelectedList } from './actions';
import './picker.css';

/** Cards / pick tiles are 4:5 object-cover, columns at most 2x the minimum (180px / 120px). */
const CARD_SLOTS = [{ width: 360, height: 450, unit: 'px' as const }];
const PICK_SLOTS = [{ width: 240, height: 300, unit: 'px' as const }];

type Values = Record<string, unknown>;

export function SelectedEditor({
  data,
  artists,
  scenePool,
}: {
  data: SelectedEditorData;
  artists: ArtistOption[];
  scenePool: PortfolioItem[];
}) {
  const cfg = SELECTED_KINDS[data.kind];
  const field = cfg.field;
  const initial = useMemo<Values>(() => ({ [field]: cfg.mode === 'scene' ? data.scene : data.works }), [cfg.mode, data.scene, data.works, field]);

  const editor = useDocumentEditor<Values>({
    initial,
    initialStatus: data.status,
    exists: data.exists,
    save: (changed) => saveSelectedList(data.kind, changed[field]),
    publish: () => publishSelectedList(data.kind),
    discard: async () => {
      const res = await discardSelectedList(data.kind);
      return { ok: res.ok, error: res.error, values: res.values as Values | null | undefined };
    },
  });
  const value = editor.values[field] as unknown[];
  const count = value.length;

  return (
    <EditorLayout
      editor={editor}
      title={cfg.title}
      backHref="/admin/selected-works"
      backLabel="Listelere dön"
      previewHref={cfg.previewHref}
      caps={{ publish: 'selected.manage' }}
      aside={
        <div className="a-stack">
          <p className="a-label">Sayı</p>
          <p className="a-mono">
            {String(count).padStart(2, '0')} / {String(cfg.max).padStart(2, '0')}
          </p>
          <p className="a-hint">{cfg.intro}</p>
          <p className="a-hint">
            Yayınla yalnızca bu listeyi yayına alır; Sayfa Metinleri’ndeki bekleyen değişiklikler taslakta kalır.
          </p>
          <p className="a-hint">
            <kbd className="a-kbd">Ctrl S</kbd> kaydet · <kbd className="a-kbd">Ctrl Enter</kbd> yayınla
          </p>
        </div>
      }
    >
      {cfg.mode === 'work' ? (
        <WorkList
          max={cfg.max}
          items={value as SelectedWorkItem[]}
          onChange={(next) => editor.setField(field, next)}
          artists={artists}
        />
      ) : (
        <SceneList max={cfg.max} ids={value as string[]} onChange={(next) => editor.setField(field, next)} pool={scenePool} />
      )}
    </EditorLayout>
  );
}

/* ── artist + portfolio image picks ──────────────────────────────────── */

function WorkList({
  items,
  onChange,
  artists,
  max,
}: {
  items: SelectedWorkItem[];
  onChange: (next: SelectedWorkItem[]) => void;
  artists: ArtistOption[];
  max: number;
}) {
  const toast = useToast();
  const byId = useMemo(() => new Map(artists.map((a) => [a._id, a])), [artists]);
  const [artistId, setArtistId] = useState<string | null>(null);
  const [cache, setCache] = useState<Record<string, AdminImage[]>>({});
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const itemsRef = useRef(items);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  const full = items.length >= max;
  const used = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of items) m.set(i.image.asset._ref, (m.get(i.image.asset._ref) ?? 0) + 1);
    return m;
  }, [items]);

  const pickArtist = useCallback(
    async (ids: string[]) => {
      const id = ids[0] ?? null;
      setArtistId(id);
      if (!id || cache[id]) return;
      setLoading(true);
      try {
        const images = await loadArtistPortfolio(id);
        setCache((c) => ({ ...c, [id]: images }));
      } catch {
        toast.error('Portfolyo yüklenemedi.');
      } finally {
        setLoading(false);
      }
    },
    [cache, toast],
  );

  const add = (photographer: string, image: AdminImage) => {
    if (itemsRef.current.length >= max) {
      toast.error(`En fazla ${max} iş eklenebilir.`);
      return;
    }
    const next = [...itemsRef.current, { _key: randomKey(), photographer, image: { ...image, _key: randomKey() }, workTitle: '' }];
    itemsRef.current = next;
    onChange(next);
  };

  const upload = async (file: File) => {
    if (!artistId) return;
    const reason = rejectReason(file);
    if (reason) {
      toast.error(reason);
      return;
    }
    setUploading(true);
    try {
      const asset = await uploadImageFile(file);
      add(artistId, { _type: 'image', _key: randomKey(), asset: { _type: 'reference', _ref: asset.assetId } });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Yükleme başarısız.');
    } finally {
      setUploading(false);
    }
  };

  const setTitle = (key: string, workTitle: string) => onChange(items.map((i) => (i._key === key ? { ...i, workTitle } : i)));
  const remove = (key: string) => onChange(items.filter((i) => i._key !== key));

  const images = artistId ? cache[artistId] : undefined;

  const renderCard = (w: SelectedWorkItem, c: SortableItemControls) => {
    const url = assetUrl(w.image.asset._ref);
    const a = byId.get(w.photographer);
    const name = a ? toNameCase(a.fullName) : 'Silinmiş sanatçı';
    return (
      <article className={`sw-card ${c.isDragging ? 'is-dragging' : ''}`}>
        <div className="sw-card__media">
          {url ? <Image src={url} alt="" fill sizes={coverSizes(url, CARD_SLOTS)} className="a-cover" /> : null}
          <span className="a-tile__index a-mono">{String(c.index + 1).padStart(2, '0')}</span>
        </div>
        <div className="sw-card__body">
          <p className="sw-card__name">{name}</p>
          <input
            className="a-input a-input--sm"
            aria-label={`${name}: iş başlığı`}
            placeholder="İş başlığı (boşsa yedek)"
            value={w.workTitle}
            maxLength={160}
            onChange={(e) => setTitle(w._key, e.target.value)}
          />
          <div className="sw-card__actions">
            <OrderControls name={name} c={c} />
            <Button size="sm" variant="ghost" icon="trash" iconOnly label={`${name} işini listeden çıkar`} onClick={() => remove(w._key)} />
          </div>
        </div>
      </article>
    );
  };

  return (
    <>
      <EditorSection index="01" title="Liste">
        {items.length === 0 ? (
          <p className="a-muted">Henüz iş seçilmedi. Aşağıdan bir sanatçı seçip portfolyosundan görsel ekleyin.</p>
        ) : (
          <SortableList
            label="Seçili işler"
            items={items}
            getId={(w) => w._key}
            onReorder={(next) => onChange(next)}
            layout="grid"
            className="sw-grid"
            renderItem={renderCard}
          />
        )}
      </EditorSection>

      <EditorSection index="02" title="İş ekle">
        <div className="sw-picker">
          <ReferencePicker
            label="Sanatçı"
            hint={full ? `Liste dolu (${max}). Yeni iş eklemek için birini çıkarın.` : 'Sanatçıyı seçin, portfolyosundan görsele tıklayarak ekleyin.'}
            options={artists}
            max={1}
            value={artistId ? [artistId] : []}
            onChange={(ids) => void pickArtist(ids)}
          />
          {artistId ? (
            <>
              <div className="a-toolbar">
                <Button size="sm" icon="upload" onClick={() => fileRef.current?.click()} disabled={uploading || full}>
                  {uploading ? 'Yükleniyor…' : 'Bilgisayardan yükle'}
                </Button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void upload(f);
                    e.target.value = '';
                  }}
                />
                <span className="a-hint">Yüklenen görsel doğrudan listeye eklenir.</span>
              </div>
              {loading ? <p className="a-muted">Portfolyo yükleniyor…</p> : null}
              {images && images.length === 0 ? <p className="a-muted">Bu sanatçının portfolyo görseli yok. Sanatçı sayfasından ekleyin ya da yukarıdan yükleyin.</p> : null}
              {images && images.length > 0 ? (
                <ul className="sw-pick" aria-label="Portfolyo görselleri">
                  {images.map((img, idx) => {
                    const url = assetUrl(img.asset._ref);
                    const n = used.get(img.asset._ref) ?? 0;
                    return (
                      <li key={img._key}>
                        <button
                          type="button"
                          className={`sw-pick__btn ${n ? 'is-used' : ''}`}
                          disabled={full}
                          aria-label={`Görsel ${idx + 1}${n ? ' (listede)' : ''} — listeye ekle`}
                          onClick={() => add(artistId, img)}
                        >
                          {url ? <Image src={url} alt="" fill sizes={coverSizes(url, PICK_SLOTS)} className="a-cover" /> : null}
                          {n ? (
                            <span className="sw-pick__badge a-mono">
                              <Icon name="check" size={12} />
                            </span>
                          ) : null}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </>
          ) : null}
        </div>
      </EditorSection>
    </>
  );
}

/* ── AI scene: AI portfolio references ───────────────────────────────── */

function SceneList({ ids, onChange, pool, max }: { ids: string[]; onChange: (next: string[]) => void; pool: PortfolioItem[]; max: number }) {
  const toast = useToast();
  const byId = useMemo(() => new Map(pool.map((p) => [p._id, p])), [pool]);
  const chosen = new Set(ids);
  const full = ids.length >= max;

  const toggle = (id: string) => {
    if (chosen.has(id)) onChange(ids.filter((x) => x !== id));
    else if (full) toast.error(`En fazla ${max} görsel seçilebilir.`);
    else onChange([...ids, id]);
  };

  const renderCard = (id: string, c: SortableItemControls) => {
    const item = byId.get(id);
    const url = item ? assetUrl(item.assetRef) : null;
    return (
      <article className={`sw-card ${c.isDragging ? 'is-dragging' : ''}`}>
        <div className="sw-card__media">
          {url ? (
            <Image src={url} alt="" fill sizes={coverSizes(url, CARD_SLOTS)} className="a-cover" />
          ) : (
            <span className="a-workcard__noimg">
              <Icon name="alert" /> Silinmiş görsel
            </span>
          )}
          <span className="a-tile__index a-mono">{String(c.index + 1).padStart(2, '0')}</span>
        </div>
        <div className="sw-card__body">
          <div className="sw-card__actions">
            <OrderControls name={`Sahne ${c.index + 1}`} c={c} />
            <Button size="sm" variant="ghost" icon="trash" iconOnly label={`Sahne ${c.index + 1} görselini çıkar`} onClick={() => toggle(id)} />
          </div>
        </div>
      </article>
    );
  };

  return (
    <>
      <EditorSection index="01" title="Sahne sırası">
        {ids.length === 0 ? (
          <p className="a-muted">Seçim yok — sitede portfolyonun ilk 4 görseli gösterilir.</p>
        ) : (
          <SortableList label="Sahne görselleri" items={ids} getId={(x) => x} onReorder={(next) => onChange(next)} layout="grid" className="sw-grid" renderItem={renderCard} />
        )}
      </EditorSection>
      <EditorSection index="02" title="AI portfolyodan seç">
        <p className="a-hint">{full ? `Liste dolu (${max}).` : 'Görsele tıklayarak ekleyin ya da çıkarın.'}</p>
        {pool.length === 0 ? (
          <p className="a-muted">AI portfolyoda görsel yok. Önce AI Portfolyo bölümünden yükleyin.</p>
        ) : (
          <ul className="sw-pick" aria-label="AI portfolyo görselleri">
            {pool.map((p, idx) => {
              const url = assetUrl(p.assetRef);
              const pos = ids.indexOf(p._id);
              return (
                <li key={p._id}>
                  <button
                    type="button"
                    className={`sw-pick__btn ${pos >= 0 ? 'is-used' : ''}`}
                    disabled={full && pos < 0}
                    aria-pressed={pos >= 0}
                    aria-label={`Görsel ${idx + 1}${pos >= 0 ? `, sahnede ${pos + 1}. sırada` : ''}`}
                    onClick={() => toggle(p._id)}
                  >
                    {url ? <Image src={url} alt="" fill sizes={coverSizes(url, PICK_SLOTS)} className="a-cover" /> : null}
                    {pos >= 0 ? <span className="sw-pick__badge a-mono">{pos + 1}</span> : null}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </EditorSection>
    </>
  );
}
