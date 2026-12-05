'use client';

import { useId, useState, type CSSProperties, type ReactNode } from 'react';
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DraggableAttributes,
  type DraggableSyntheticListeners,
} from '@dnd-kit/core';
import {
  arrayMove,
  rectSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

import { rankAt } from './rank';

export interface SortableItemControls {
  index: number;
  /** Spread on the drag handle button (pointer + keyboard drag). */
  handleProps: DraggableAttributes & Partial<NonNullable<DraggableSyntheticListeners>>;
  moveUp?: () => void;
  moveDown?: () => void;
  isDragging: boolean;
  disabled: boolean;
}

/**
 * Optimistic drag-reorder list/grid. When `getRank` is given, each move also
 * reports the moved item's new lexorank between its neighbours, so the
 * caller patches one document (orderRank) instead of the whole list.
 * On failure, `onReorder` may throw — the previous order is restored.
 */
export function SortableList<T>({
  items,
  getId,
  getRank,
  onReorder,
  renderItem,
  layout = 'list',
  disabled = false,
  className,
  label,
}: {
  items: T[];
  getId: (item: T) => string;
  getRank?: (item: T) => string | null | undefined;
  onReorder: (next: T[], moved: { id: string; index: number; rank?: string }) => Promise<void> | void;
  renderItem: (item: T, controls: SortableItemControls) => ReactNode;
  layout?: 'list' | 'grid';
  disabled?: boolean;
  className?: string;
  label: string;
}) {
  const dndId = useId();
  const [order, setOrder] = useState(items);
  const [synced, setSynced] = useState(items);
  const [announce, setAnnounce] = useState('');
  // New items from the parent (filter, refresh) replace the optimistic order.
  if (items !== synced) {
    setSynced(items);
    setOrder(items);
  }

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  async function move(from: number, to: number) {
    if (disabled || from === to || to < 0 || to >= order.length) return;
    const prev = order;
    const next = arrayMove(order, from, to);
    setOrder(next);
    setAnnounce(`${from + 1}. öğe ${to + 1}. sıraya taşındı.`);
    try {
      await onReorder(next, { id: getId(next[to]), index: to, rank: getRank ? rankAt(next, to, getRank) : undefined });
    } catch {
      setOrder(prev);
      setAnnounce('Sıralama kaydedilemedi, eski sıraya dönüldü.');
    }
  }

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = order.findIndex((i) => getId(i) === active.id);
    const to = order.findIndex((i) => getId(i) === over.id);
    if (from >= 0 && to >= 0) void move(from, to);
  };

  return (
    <DndContext id={dndId} sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <SortableContext
        items={order.map(getId)}
        strategy={layout === 'grid' ? rectSortingStrategy : verticalListSortingStrategy}
        disabled={disabled}
      >
        <ol className={className ?? (layout === 'grid' ? 'a-sortgrid' : 'a-sortlist')} aria-label={label}>
          {order.map((item, index) => (
            <SortableRow key={getId(item)} id={getId(item)} disabled={disabled}>
              {(handleProps, isDragging) =>
                renderItem(item, {
                  index,
                  handleProps,
                  isDragging,
                  disabled,
                  moveUp: index > 0 ? () => void move(index, index - 1) : undefined,
                  moveDown: index < order.length - 1 ? () => void move(index, index + 1) : undefined,
                })
              }
            </SortableRow>
          ))}
        </ol>
      </SortableContext>
      <p className="a-sr" aria-live="polite">
        {announce}
      </p>
    </DndContext>
  );
}

function SortableRow({
  id,
  disabled,
  children,
}: {
  id: string;
  disabled: boolean;
  children: (handleProps: SortableItemControls['handleProps'], isDragging: boolean) => ReactNode;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id, disabled });
  const style: CSSProperties = { transform: CSS.Transform.toString(transform), transition, zIndex: isDragging ? 2 : undefined };
  return (
    <li ref={setNodeRef} style={style} className={isDragging ? 'is-dragging' : undefined}>
      {children({ ...attributes, ...listeners } as SortableItemControls['handleProps'], isDragging)}
    </li>
  );
}
