'use client';

import {
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS as DndCSS } from '@dnd-kit/utilities';
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  DragHandleIcon,
  EditIcon,
  StarIcon,
  TrashIcon,
} from '@sanity/icons';
import { Spinner } from '@sanity/ui';
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';

export interface DraggableGridItem {
  id: string;
  previewUrl: string | null;
  label?: string;
  footer?: ReactNode;
  /** Alt text shown in an inline field when the grid has `onAltChange`. */
  alt?: string;
}

type GridColumns = number | number[];

interface SortableTileProps {
  item: DraggableGridItem;
  index: number;
  total: number;
  readOnly: boolean;
  selected: boolean;
  thumbHeight: number;
  canReorder: boolean;
  instantRemove: boolean;
  editable: boolean;
  altEditable: boolean;
  onRemove: (index: number) => void;
  onMove: (index: number, to: number, action: string) => void;
  onOpen: (index: number) => void;
  onAlt: (index: number, value: string) => void;
}

/** Inline alt field: local draft, committed on blur / Enter so typing never re-renders the grid. */
function AltField({ value, onCommit }: { value: string; onCommit: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  return (
    <input
      type="text"
      className="f28-tile__alt"
      value={draft}
      placeholder="Alt metin"
      aria-label="Alt metin"
      maxLength={160}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== value && onCommit(draft.trim())}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          (e.target as HTMLInputElement).blur();
        }
      }}
    />
  );
}

function SortableTileBase({
  item,
  index,
  total,
  readOnly,
  selected,
  thumbHeight,
  canReorder,
  instantRemove,
  editable,
  altEditable,
  onRemove,
  onMove,
  onOpen,
  onAlt,
}: SortableTileProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
    disabled: readOnly || !canReorder,
  });
  // Two-step delete when there is no undo: first click arms, second (within 4s) removes.
  const [confirming, setConfirming] = useState(false);
  useEffect(() => {
    if (!confirming) return;
    const timer = setTimeout(() => setConfirming(false), 4000);
    return () => clearTimeout(timer);
  }, [confirming]);

  const style: CSSProperties = {
    transform: DndCSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 2 : undefined,
    ['--f28-tile-h' as string]: `${thumbHeight}px`,
  };

  const label = item.label ?? `${index + 1} / ${total}`;

  return (
    <div
      ref={setNodeRef}
      data-tile-id={item.id}
      className={[
        'f28-tile',
        editable ? 'f28-tile--editable' : '',
        selected ? 'is-selected' : '',
        isDragging ? 'is-dragging' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      style={style}
    >
      <div
        className="f28-tile__media"
        role={editable ? 'button' : undefined}
        tabIndex={editable ? 0 : undefined}
        aria-label={editable ? `${label} — detayları düzenle` : undefined}
        onClick={() => editable && onOpen(index)}
        onKeyDown={(e) => {
          if (editable && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            onOpen(index);
          }
        }}
      >
        {item.previewUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={item.previewUrl}
            alt=""
            className="f28-tile__img"
            loading="lazy"
            decoding="async"
            draggable={false}
          />
        ) : (
          <span className="f28-tile__spinner">
            <Spinner muted />
          </span>
        )}
        {editable ? (
          <span className="f28-tile__edit" aria-hidden>
            <EditIcon /> Düzenle
          </span>
        ) : null}
        <span className="f28-tile__index">{label}</span>
      </div>

      {!readOnly ? (
        <div className="f28-tile__bar" role="toolbar" aria-label={`${label} işlemleri`}>
          {canReorder ? (
            <>
              <button
                type="button"
                className="f28-tile__btn"
                title="Sürükleyerek sırala"
                aria-label="Sürükleyerek sırala"
                data-action="drag"
                style={{ cursor: isDragging ? 'grabbing' : 'grab', touchAction: 'none' }}
                {...attributes}
                {...listeners}
              >
                <DragHandleIcon />
              </button>
              <button
                type="button"
                className="f28-tile__btn"
                title="Bir öncekiyle yer değiştir"
                aria-label="Bir öne taşı"
                data-action="prev"
                disabled={index === 0}
                onClick={() => onMove(index, index - 1, 'prev')}
              >
                <ArrowLeftIcon />
              </button>
              <button
                type="button"
                className="f28-tile__btn"
                title="Bir sonrakiyle yer değiştir"
                aria-label="Bir sona taşı"
                data-action="next"
                disabled={index === total - 1}
                onClick={() => onMove(index, index + 1, 'next')}
              >
                <ArrowRightIcon />
              </button>
              <button
                type="button"
                className="f28-tile__btn"
                title="Kapak yap — en başa taşı"
                aria-label="Kapak yap"
                data-action="first"
                disabled={index === 0}
                onClick={() => onMove(index, 0, 'first')}
              >
                <StarIcon />
              </button>
            </>
          ) : null}
          <button
            type="button"
            className={`f28-tile__btn f28-tile__btn--danger${confirming ? ' is-armed' : ''}`}
            title={confirming ? 'Silmek için tekrar tıkla' : 'Kaldır'}
            aria-label={confirming ? 'Silmeyi onayla' : 'Kaldır'}
            data-action="remove"
            onClick={() => {
              if (instantRemove || confirming) {
                setConfirming(false);
                onRemove(index);
                return;
              }
              setConfirming(true);
            }}
            onBlur={() => setConfirming(false)}
          >
            <TrashIcon />
            {confirming ? <span aria-hidden>Sil?</span> : null}
          </button>
        </div>
      ) : null}

      {altEditable ? (
        <div className="f28-tile__foot">
          {readOnly ? null : <AltField key={item.alt ?? ''} value={item.alt ?? ''} onCommit={(v) => onAlt(index, v)} />}
        </div>
      ) : null}
      {item.footer ? <div className="f28-tile__foot">{item.footer}</div> : null}
    </div>
  );
}

// Compare item *fields*, not identity: parents rebuild `items` on every patch.
const SortableTile = memo(SortableTileBase, (a, b) => {
  const { item: ai, ...ar } = a;
  const { item: bi, ...br } = b;
  if (
    ai.id !== bi.id ||
    ai.previewUrl !== bi.previewUrl ||
    ai.label !== bi.label ||
    ai.alt !== bi.alt ||
    ai.footer !== bi.footer
  ) {
    return false;
  }
  return (Object.keys(ar) as (keyof typeof ar)[]).every((k) => ar[k] === br[k]);
});

interface DraggableImageGridProps {
  items: DraggableGridItem[];
  readOnly?: boolean;
  selectedId?: string;
  /** Responsive column count; default `[1, 2, 3]`. AI galleries use `[1, 3, 5]`. */
  columns?: GridColumns;
  thumbHeight?: number;
  /** Omit to hide drag, move and "Kapak yap" controls. */
  onReorder?: (fromIndex: number, toIndex: number) => void;
  onRemove: (index: number) => void;
  onItemClick?: (index: number) => void;
  /** Provide to show an inline alt-text field under each image. */
  onAltChange?: (index: number, alt: string) => void;
  /** Remove is a single click (the caller offers undo) instead of two-step confirm. */
  instantRemove?: boolean;
}

function columnVars(columns: GridColumns): CSSProperties {
  const list = Array.isArray(columns) ? columns : [columns];
  const at = (i: number) => list[Math.min(i, list.length - 1)] ?? 1;
  return {
    ['--cols-sm' as string]: at(0),
    ['--cols-md' as string]: at(1),
    ['--cols-lg' as string]: at(2),
  };
}

export function DraggableImageGrid({
  items,
  readOnly = false,
  selectedId,
  columns = [1, 2, 3],
  thumbHeight = 200,
  onReorder,
  onRemove,
  onItemClick,
  onAltChange,
  instantRemove = false,
}: DraggableImageGridProps) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const rootRef = useRef<HTMLDivElement>(null);
  const focusAfter = useRef<{ id: string; action: string } | null>(null);

  // Latest props behind refs keep the tile callbacks stable, so memoised tiles skip re-render.
  const live = useRef({ items, onReorder, onRemove, onItemClick, onAltChange });
  useEffect(() => {
    live.current = { items, onReorder, onRemove, onItemClick, onAltChange };
  });

  const ids = useMemo(() => items.map((i) => i.id), [items]);

  // A DOM move drops keyboard focus — put it back on the same control.
  useEffect(() => {
    const target = focusAfter.current;
    if (!target) return;
    focusAfter.current = null;
    const el = rootRef.current?.querySelector<HTMLElement>(
      `[data-tile-id="${window.CSS.escape(target.id)}"] [data-action="${target.action}"]`,
    );
    if (el && !(el as HTMLButtonElement).disabled) el.focus();
    else rootRef.current?.querySelector<HTMLElement>(`[data-tile-id="${window.CSS.escape(target.id)}"] [data-action]:not(:disabled)`)?.focus();
  }, [items]);

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const fromIndex = ids.indexOf(String(active.id));
    const toIndex = ids.indexOf(String(over.id));
    if (fromIndex < 0 || toIndex < 0) return;
    live.current.onReorder?.(fromIndex, toIndex);
  };

  const move = useCallback((index: number, to: number, action: string) => {
    const id = live.current.items[index]?.id;
    if (id) focusAfter.current = { id, action };
    live.current.onReorder?.(index, to);
  }, []);
  const remove = useCallback((index: number) => live.current.onRemove(index), []);
  const open = useCallback((index: number) => live.current.onItemClick?.(index), []);
  const alt = useCallback((index: number, v: string) => live.current.onAltChange?.(index, v), []);

  const canReorder = !!onReorder;

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
      <SortableContext items={ids} strategy={rectSortingStrategy}>
        <div ref={rootRef} className="f28-thumb-grid f28-tile-grid" style={columnVars(columns)}>
          {items.map((item, index) => (
            <SortableTile
              key={item.id}
              item={item}
              index={index}
              total={items.length}
              readOnly={readOnly}
              selected={selectedId === item.id}
              thumbHeight={thumbHeight}
              canReorder={canReorder}
              instantRemove={instantRemove}
              editable={!!onItemClick}
              altEditable={!!onAltChange}
              onRemove={remove}
              onMove={move}
              onOpen={open}
              onAlt={alt}
            />
          ))}
        </div>
      </SortableContext>
    </DndContext>
  );
}

/** Reorder array in memory (for patch-based arrays). */
export function reorderArray<T>(items: T[], fromIndex: number, toIndex: number): T[] {
  return arrayMove(items, fromIndex, toIndex);
}
