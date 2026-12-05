'use client';

import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { arrayMove, rectSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

import Image from '@/components/Image';
import { assetUrl, imageFromAsset } from '@/lib/admin/image';
import type { AdminImage } from '@/lib/admin/types';

import { Button } from './Button';
import { Icon } from './Icon';
import { MEDIA_PICKER_READY, MediaPickerDialog } from './MediaPickerDialog';
import { useToast } from './Toast';
import { rejectReason, runPool, UPLOAD_CONCURRENCY, uploadImageFile } from './upload';

/** Tiles are object-contain, so the box width is the rendered width. */
const TILE_SIZES = '(max-width: 767px) 50vw, 280px';

interface Pending {
  id: string;
  name: string;
  preview: string;
  progress: number;
  error?: string;
}

/**
 * Image array editor: drop zone + parallel uploads (3 at a time, per-file
 * progress, optimistic blob previews), drag reorder (pointer or keyboard via
 * the handle) plus explicit move buttons, "Kapak yap", remove with undo and
 * optional per-image alt text. The first image is the cover.
 */
export function ImageGrid({
  label = 'Görseller',
  hint,
  value,
  onChange,
  withAlt = false,
  max = 200,
}: {
  label?: string;
  hint?: string;
  value: AdminImage[];
  onChange: (next: AdminImage[]) => void;
  withAlt?: boolean;
  max?: number;
}) {
  const id = useId();
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [announce, setAnnounce] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);

  // Latest value for async completions (several uploads finish between renders).
  const valueRef = useRef(value);
  useEffect(() => {
    valueRef.current = value;
  }, [value]);
  const commit = (next: AdminImage[]) => {
    valueRef.current = next;
    onChange(next);
  };

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const move = (from: number, to: number) => {
    if (to < 0 || to >= value.length || from === to) return;
    commit(arrayMove(value, from, to));
    setAnnounce(`Görsel ${from + 1}, ${to + 1}. sıraya taşındı.`);
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = value.findIndex((v) => v._key === active.id);
    const to = value.findIndex((v) => v._key === over.id);
    if (from >= 0 && to >= 0) move(from, to);
  };

  const remove = (index: number) => {
    const removed = value[index];
    commit(value.filter((_, i) => i !== index));
    toast.show('Görsel kaldırıldı.', {
      action: {
        label: 'Geri al',
        onClick: () => {
          const list = [...valueRef.current];
          list.splice(Math.min(index, list.length), 0, removed);
          commit(list);
        },
      },
    });
  };

  const setAlt = (index: number, alt: string) => {
    commit(value.map((img, i) => (i === index ? { ...img, alt: alt || undefined } : img)));
  };

  async function addFiles(fileList: FileList | File[]) {
    const files = Array.from(fileList);
    const accepted: File[] = [];
    for (const f of files) {
      const reason = rejectReason(f);
      if (reason) toast.error(reason);
      else accepted.push(f);
    }
    // Single-image field (e.g. artist cover): a new image replaces the current one, with undo.
    const replacing = max === 1 && valueRef.current.length === 1 && pending.length === 0;
    const room = replacing ? 1 : max - valueRef.current.length - pending.length;
    if (accepted.length > room) toast.error(`En fazla ${max} görsel eklenebilir.`);
    const batch = accepted.slice(0, Math.max(0, room));
    if (batch.length === 0) return;
    const previous = replacing ? valueRef.current : null;

    const items: Pending[] = batch.map((f) => ({
      id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      name: f.name,
      preview: URL.createObjectURL(f),
      progress: 0,
    }));
    setPending((list) => [...list, ...items]);

    // Keep selection order: append finished uploads only from the head of the batch.
    const done: (AdminImage | null | undefined)[] = new Array(batch.length);
    let head = 0;
    const flush = () => {
      const ready: AdminImage[] = [];
      while (head < done.length && done[head] !== undefined) {
        const img = done[head];
        if (img) ready.push(img);
        head++;
      }
      if (!ready.length) return;
      if (previous) {
        commit(ready.slice(0, 1));
        toast.show('Kapak değiştirildi.', { action: { label: 'Geri al', onClick: () => commit(previous) } });
      } else {
        commit([...valueRef.current, ...ready]);
      }
    };
    const finish = (i: number) => {
      setPending((list) => list.filter((p) => p.id !== items[i].id));
      URL.revokeObjectURL(items[i].preview);
    };

    let failed = 0;
    await runPool(batch, UPLOAD_CONCURRENCY, async (file, i) => {
      try {
        const asset = await uploadImageFile(file, (fraction) =>
          setPending((list) => list.map((p) => (p.id === items[i].id ? { ...p, progress: fraction } : p))),
        );
        done[i] = imageFromAsset(asset.assetId);
        finish(i);
      } catch (err) {
        failed++;
        done[i] = null;
        const message = err instanceof Error ? err.message : 'Yükleme başarısız.';
        setPending((list) => list.map((p) => (p.id === items[i].id ? { ...p, error: message } : p)));
      }
      flush();
    });
    const ok = batch.length - failed;
    if (ok > 0) setAnnounce(`${ok} görsel yüklendi.`);
    if (failed > 0) toast.error(`${failed} görsel yüklenemedi.`);
  }

  // Images chosen in the media library: same rules as uploads (max === 1 replaces with undo).
  const addPicked = (picked: AdminImage[]) => {
    setPickerOpen(false);
    if (picked.length === 0) return;
    if (max === 1) {
      const previous = valueRef.current;
      commit(picked.slice(0, 1));
      if (previous.length) toast.show('Kapak değiştirildi.', { action: { label: 'Geri al', onClick: () => commit(previous) } });
      setAnnounce('Görsel kütüphaneden eklendi.');
      return;
    }
    const room = Math.max(0, max - valueRef.current.length - pending.length);
    if (picked.length > room) toast.error(`En fazla ${max} görsel eklenebilir.`);
    const batch = picked.slice(0, room);
    if (batch.length === 0) return;
    commit([...valueRef.current, ...batch]);
    setAnnounce(`${batch.length} görsel kütüphaneden eklendi.`);
  };
  const pickerMax = max === 1 ? 1 : Math.max(1, max - value.length - pending.length);
  const pickerDisabled = max !== 1 && max - value.length - pending.length <= 0;

  const dismissPending = (pid: string) =>
    setPending((list) => {
      const p = list.find((x) => x.id === pid);
      if (p) URL.revokeObjectURL(p.preview);
      return list.filter((x) => x.id !== pid);
    });

  return (
    <div className="a-field">
      <div className="a-field__row">
        <span className="a-label" id={`${id}-label`}>
          {label}
        </span>
        <span className="a-count a-mono">{String(value.length).padStart(2, '0')}</span>
      </div>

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
          void addFiles(e.dataTransfer.files);
        }}
      >
        <Icon name="upload" size={22} />
        <p>
          Görselleri buraya bırakın ya da{' '}
          <button type="button" className="a-link" onClick={() => inputRef.current?.click()}>
            bilgisayardan seçin
          </button>
        </p>
        <p className="a-hint">
          {max === 1 && value.length === 1
            ? 'Yeni görsel mevcut görselin yerine geçer (geri alınabilir) · '
            : ''}
          JPG, PNG, WebP, AVIF · dosya başına en fazla 40 MB (büyükler tarayıcıda küçültülür) · aynı anda 3 yükleme
        </p>
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          multiple={max !== 1}
          hidden
          aria-labelledby={`${id}-label`}
          onChange={(e) => {
            if (e.target.files) void addFiles(e.target.files);
            e.target.value = '';
          }}
        />
      </div>
      {MEDIA_PICKER_READY ? (
        <div className="a-field__row">
          <Button icon="image" onClick={() => setPickerOpen(true)} disabled={pickerDisabled}>
            Kütüphaneden seç
          </Button>
        </div>
      ) : null}
      {hint ? <p className="a-hint">{hint}</p> : null}
      {MEDIA_PICKER_READY ? (
        <MediaPickerDialog open={pickerOpen} max={pickerMax} onClose={() => setPickerOpen(false)} onPick={addPicked} />
      ) : null}

      {value.length > 0 || pending.length > 0 ? (
        <DndContext id={`${id}-dnd`} sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={value.map((v) => v._key)} strategy={rectSortingStrategy}>
            <ol className="a-imagegrid" aria-labelledby={`${id}-label`}>
              {value.map((img, i) => (
                <ImageTile
                  key={img._key}
                  image={img}
                  index={i}
                  total={value.length}
                  withAlt={withAlt}
                  onMove={move}
                  onRemove={remove}
                  onAlt={setAlt}
                />
              ))}
              {pending.map((p) => (
                <li key={p.id} className={`a-tile is-pending ${p.error ? 'is-error' : ''}`}>
                  <div className="a-tile__media">
                    {/* Local blob preview — not a CDN image, so plain <img>. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={p.preview} alt="" />
                  </div>
                  <div className="a-tile__bar">
                    {p.error ? (
                      <>
                        <span className="a-error a-tile__msg">{p.error}</span>
                        <button type="button" className="a-iconbtn" aria-label="Kaldır" onClick={() => dismissPending(p.id)}>
                          <Icon name="close" size={16} />
                        </button>
                      </>
                    ) : (
                      <>
                        <span className="a-mono a-tile__msg">{Math.round(p.progress * 100)}%</span>
                        <span className="a-progress" role="progressbar" aria-label={`${p.name} yükleniyor`} aria-valuenow={Math.round(p.progress * 100)} aria-valuemin={0} aria-valuemax={100}>
                          <span style={{ transform: `scaleX(${p.progress})` }} />
                        </span>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          </SortableContext>
        </DndContext>
      ) : null}
      <p className="a-sr" aria-live="polite">
        {announce}
      </p>
    </div>
  );
}

function ImageTile({
  image,
  index,
  total,
  withAlt,
  onMove,
  onRemove,
  onAlt,
}: {
  image: AdminImage;
  index: number;
  total: number;
  withAlt: boolean;
  onMove: (from: number, to: number) => void;
  onRemove: (index: number) => void;
  onAlt: (index: number, alt: string) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: image._key });
  const style: CSSProperties = { transform: CSS.Transform.toString(transform), transition };
  const url = assetUrl(image.asset._ref);
  const n = index + 1;
  return (
    <li ref={setNodeRef} style={style} className={`a-tile ${isDragging ? 'is-dragging' : ''}`}>
      <div className="a-tile__media">
        {url ? <Image src={url} alt={image.alt || `Görsel ${n}`} fill sizes={TILE_SIZES} className="a-contain" /> : null}
        <span className="a-tile__index a-mono">{String(n).padStart(2, '0')}</span>
        {index === 0 ? <span className="a-tile__cover">Kapak</span> : null}
      </div>
      <div className="a-tile__bar">
        <button type="button" className="a-iconbtn a-tile__handle" aria-label={`Görsel ${n}: sürükleyerek taşı`} {...attributes} {...listeners}>
          <Icon name="drag" size={16} />
        </button>
        <button type="button" className="a-iconbtn" aria-label={`Görsel ${n}: sola taşı`} disabled={index === 0} onClick={() => onMove(index, index - 1)}>
          <Icon name="left" size={16} />
        </button>
        <button type="button" className="a-iconbtn" aria-label={`Görsel ${n}: sağa taşı`} disabled={index === total - 1} onClick={() => onMove(index, index + 1)}>
          <Icon name="right" size={16} />
        </button>
        <button type="button" className="a-iconbtn" aria-label={`Görsel ${n}: kapak yap`} title="Kapak yap" disabled={index === 0} onClick={() => onMove(index, 0)}>
          <Icon name="star" size={16} />
        </button>
        <button type="button" className="a-iconbtn a-iconbtn--danger" aria-label={`Görsel ${n}: kaldır`} onClick={() => onRemove(index)}>
          <Icon name="trash" size={16} />
        </button>
      </div>
      {withAlt ? (
        <input
          className="a-input a-input--sm"
          aria-label={`Görsel ${n} alt metni`}
          placeholder="Alt metin"
          value={image.alt ?? ''}
          maxLength={160}
          onChange={(e) => onAlt(index, e.target.value)}
        />
      ) : null}
    </li>
  );
}
