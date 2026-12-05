'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';

import Image from '@/components/Image';
import type { ProductionListItem } from '@/lib/admin/production.shared';
import { coverSizes, type CoverSlot } from '@/lib/imageSizes';

import { ButtonLink } from '../../_ui/Button';
import { EmptyState } from '../../_ui/EmptyState';
import { Icon } from '../../_ui/Icon';
import { SortableList, type SortableItemControls } from '../../_ui/SortableList';
import { StatusBadge } from '../../_ui/StatusBadge';
import { useToast } from '../../_ui/Toast';
import { OrderControls } from '../artists/OrderControls';
import { setProductionOrder } from './actions';

/** Grid tiles are 4:5 object-cover; columns: 2 / 3 / 4 / 5 (see .a-worksgrid). */
const GRID_SLOTS: CoverSlot[] = [
  { media: '(max-width: 767px)', width: 50, height: 62.5 },
  { media: '(max-width: 1279px)', width: 34, height: 42.5 },
  { media: '(max-width: 1679px)', width: 22, height: 27.5 },
  { width: 18, height: 22.5 },
];
const ROW_SLOTS: CoverSlot[] = [{ width: 56, height: 70, unit: 'px' }];
const fold = (s: string) => s.toLocaleLowerCase('tr');

export function ProductionList({ initial }: { initial: ProductionListItem[] }) {
  const toast = useToast();
  const [items, setItems] = useState(initial);
  const [query, setQuery] = useState('');
  const [view, setView] = useState<'grid' | 'list'>('grid');

  const filtered = useMemo(() => {
    const q = fold(query.trim());
    return q ? items.filter((p) => fold(`${p.brand} ${p.title} ${p.slug}`).includes(q)) : items;
  }, [items, query]);
  const isFiltered = filtered.length !== items.length;

  const onReorder = async (next: ProductionListItem[], moved: { id: string; rank?: string }) => {
    if (!moved.rank) return;
    const res = await setProductionOrder(moved.id, moved.rank);
    if (!res.ok) {
      toast.error(res.error ?? 'Sıralama kaydedilemedi.');
      throw new Error(res.error);
    }
    setItems(next.map((p) => (p._id === moved.id ? { ...p, orderRank: moved.rank! } : p)));
  };

  if (items.length === 0) {
    return (
      <EmptyState
        title="Henüz prodüksiyon projesi yok"
        action={
          <ButtonLink href="/admin/production/new" icon="plus" variant="primary">
            İlk projeyi ekle
          </ButtonLink>
        }
      >
        Marka, başlık ve görselleri girip Yayınla’ya basın — /production sayfasında görünür.
      </EmptyState>
    );
  }

  const metaOf = (p: ProductionListItem) => [p.title, p.year].filter(Boolean).join(' · ');

  const renderGrid = (p: ProductionListItem, c: SortableItemControls) => (
    <article className={`a-workcard ${c.isDragging ? 'is-dragging' : ''}`}>
      <Link href={`/admin/production/${p._id}`} className="a-workcard__media" aria-label={`${p.brand || 'İsimsiz'} düzenle`}>
        {p.cover ? (
          <Image src={p.cover} alt="" fill sizes={coverSizes(p.cover, GRID_SLOTS)} className="a-cover" />
        ) : (
          <span className="a-workcard__noimg">
            <Icon name="image" /> Görsel yok
          </span>
        )}
        <span className="a-tile__index a-mono">{String(c.index + 1).padStart(2, '0')}</span>
      </Link>
      <div className="a-workcard__body">
        <div className="a-workcard__text">
          <p className="a-workcard__brand">{p.brand || 'İsimsiz'}</p>
          <p className="a-workcard__meta">{metaOf(p)}</p>
          <StatusBadge status={p.status} />
        </div>
        {!c.disabled ? <OrderControls name={p.brand} c={c} /> : null}
      </div>
    </article>
  );

  const renderRow = (p: ProductionListItem, c: SortableItemControls) => (
    <div className={`a-workrow ${c.isDragging ? 'is-dragging' : ''}`}>
      <span className="a-mono a-faint a-workrow__n">{String(c.index + 1).padStart(2, '0')}</span>
      <span className="a-workrow__thumb">
        {p.cover ? <Image src={p.cover} alt="" fill sizes={coverSizes(p.cover, ROW_SLOTS)} className="a-cover" /> : null}
      </span>
      <Link href={`/admin/production/${p._id}`} className="a-workrow__main">
        <span className="a-workcard__brand">{p.brand || 'İsimsiz'}</span>
        <span className="a-workcard__meta">{metaOf(p)}</span>
      </Link>
      <span className="a-mono a-faint a-workrow__count">{p.imageCount} görsel</span>
      <StatusBadge status={p.status} />
      {!c.disabled ? <OrderControls name={p.brand} c={c} /> : null}
    </div>
  );

  return (
    <div className="a-stack-lg">
      <div className="a-toolbar" role="search">
        <div className="a-combo a-toolbar__search">
          <Icon name="search" size={16} className="a-combo__icon" />
          <input
            className="a-input a-combo__input"
            placeholder="Marka, başlık ya da slug ara"
            aria-label="Projelerde ara"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div className="a-segmented" role="radiogroup" aria-label="Görünüm">
          {(['grid', 'list'] as const).map((v) => (
            <label key={v} className={`a-segmented__opt ${view === v ? 'is-on' : ''}`} title={v === 'grid' ? 'Kapak ızgarası' : 'Liste'}>
              <input type="radio" name="production-view" value={v} checked={view === v} onChange={() => setView(v)} />
              <Icon name={v} size={16} />
              <span className="a-sr">{v === 'grid' ? 'Kapak ızgarası' : 'Liste'}</span>
            </label>
          ))}
        </div>
        <span className="a-mono a-faint a-toolbar__count">
          {String(filtered.length).padStart(2, '0')} / {String(items.length).padStart(2, '0')}
        </span>
      </div>

      {isFiltered ? <p className="a-hint">Arama açıkken sıralama kapalı — sıralamak için aramayı temizleyin.</p> : null}

      {filtered.length === 0 ? (
        <EmptyState title="Eşleşen proje yok">Aramayı kısaltın.</EmptyState>
      ) : (
        <SortableList
          key={view}
          label="Prodüksiyon projeleri"
          items={filtered}
          getId={(p) => p._id}
          getRank={(p) => p.orderRank}
          onReorder={onReorder}
          layout={view}
          disabled={isFiltered}
          className={view === 'grid' ? 'a-worksgrid' : 'a-workslist'}
          renderItem={view === 'grid' ? renderGrid : renderRow}
        />
      )}
    </div>
  );
}
