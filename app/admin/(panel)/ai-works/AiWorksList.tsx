'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';

import Image from '@/components/Image';
import { AI_WORK_CATEGORIES, type AiWorkListItem } from '@/lib/admin/aiWork.shared';
import { coverSizes, type CoverSlot } from '@/lib/imageSizes';

import { ButtonLink } from '../../_ui/Button';
import { EmptyState } from '../../_ui/EmptyState';
import { Icon } from '../../_ui/Icon';
import { SortableList, type SortableItemControls } from '../../_ui/SortableList';
import { StatusBadge } from '../../_ui/StatusBadge';
import { useToast } from '../../_ui/Toast';
import { setAiWorkOrder } from './actions';

/** Grid tiles are 4:5 object-cover; columns: 2 / 3 / 4 / 5 (see .a-worksgrid). */
const GRID_SLOTS: CoverSlot[] = [
  { media: '(max-width: 767px)', width: 50, height: 62.5 },
  { media: '(max-width: 1279px)', width: 34, height: 42.5 },
  { media: '(max-width: 1679px)', width: 22, height: 27.5 },
  { width: 18, height: 22.5 },
];
const ROW_SLOTS: CoverSlot[] = [{ width: 56, height: 70, unit: 'px' }];

const CATEGORY_LABEL: Record<string, string> = { fullAi: 'Full AI', hybrid: 'Hibrit' };
const fold = (s: string) => s.toLocaleLowerCase('tr');

export function AiWorksList({ initial }: { initial: AiWorkListItem[] }) {
  const toast = useToast();
  const [items, setItems] = useState(initial);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'all' | string>('all');
  const [view, setView] = useState<'grid' | 'list'>('grid');

  const filtered = useMemo(() => {
    const q = fold(query.trim());
    return items.filter(
      (w) =>
        (category === 'all' || w.category === category) &&
        (!q || fold(`${w.brand} ${w.title} ${w.slug}`).includes(q)),
    );
  }, [items, query, category]);
  const isFiltered = filtered.length !== items.length;

  const onReorder = async (next: AiWorkListItem[], moved: { id: string; rank?: string }) => {
    if (!moved.rank) return;
    const res = await setAiWorkOrder(moved.id, moved.rank);
    if (!res.ok) {
      toast.error(res.error ?? 'Sıralama kaydedilemedi.');
      throw new Error(res.error);
    }
    setItems(next.map((w) => (w._id === moved.id ? { ...w, orderRank: moved.rank! } : w)));
  };

  if (items.length === 0) {
    return (
      <EmptyState
        title="Henüz AI çalışma yok"
        action={
          <ButtonLink href="/admin/ai-works/new" icon="plus" variant="primary">
            İlk işi ekle
          </ButtonLink>
        }
      >
        Yeni bir iş açın, görselleri sürükleyip bırakın ve Yayınla’ya basın — /ai-powered sayfasında görünür.
      </EmptyState>
    );
  }

  const renderGrid = (w: AiWorkListItem, c: SortableItemControls) => (
    <article className={`a-workcard ${c.isDragging ? 'is-dragging' : ''}`}>
      <Link href={`/admin/ai-works/${w._id}`} className="a-workcard__media" aria-label={`${w.brand || 'İsimsiz'} düzenle`}>
        {w.cover ? (
          <Image src={w.cover} alt="" fill sizes={coverSizes(w.cover, GRID_SLOTS)} className="a-cover" />
        ) : (
          <span className="a-workcard__noimg">
            <Icon name="image" /> Görsel yok
          </span>
        )}
        <span className="a-tile__index a-mono">{String(c.index + 1).padStart(2, '0')}</span>
      </Link>
      <div className="a-workcard__body">
        <div className="a-workcard__text">
          <p className="a-workcard__brand">{w.brand || 'İsimsiz'}</p>
          <p className="a-workcard__meta">
            {[w.title, CATEGORY_LABEL[w.category], w.year].filter(Boolean).join(' · ')}
          </p>
          <StatusBadge status={w.status} />
        </div>
        {!c.disabled ? <OrderControls name={w.brand} c={c} /> : null}
      </div>
    </article>
  );

  const renderRow = (w: AiWorkListItem, c: SortableItemControls) => (
    <div className={`a-workrow ${c.isDragging ? 'is-dragging' : ''}`}>
      <span className="a-mono a-faint a-workrow__n">{String(c.index + 1).padStart(2, '0')}</span>
      <span className="a-workrow__thumb">
        {w.cover ? <Image src={w.cover} alt="" fill sizes={coverSizes(w.cover, ROW_SLOTS)} className="a-cover" /> : null}
      </span>
      <Link href={`/admin/ai-works/${w._id}`} className="a-workrow__main">
        <span className="a-workcard__brand">{w.brand || 'İsimsiz'}</span>
        <span className="a-workcard__meta">{[w.title, CATEGORY_LABEL[w.category], w.year].filter(Boolean).join(' · ')}</span>
      </Link>
      <span className="a-mono a-faint a-workrow__count">{w.imageCount} görsel</span>
      <StatusBadge status={w.status} />
      {!c.disabled ? <OrderControls name={w.brand} c={c} /> : null}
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
            aria-label="AI çalışmalarda ara"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div className="a-segmented" role="radiogroup" aria-label="Tür filtresi">
          {[{ value: 'all', label: 'Tümü' }, ...AI_WORK_CATEGORIES.map((c) => ({ value: c.value, label: CATEGORY_LABEL[c.value] }))].map(
            (opt) => (
              <label key={opt.value} className={`a-segmented__opt ${category === opt.value ? 'is-on' : ''}`}>
                <input
                  type="radio"
                  name="ai-category"
                  value={opt.value}
                  checked={category === opt.value}
                  onChange={() => setCategory(opt.value)}
                />
                {opt.label}
              </label>
            ),
          )}
        </div>
        <div className="a-segmented" role="radiogroup" aria-label="Görünüm">
          {(['grid', 'list'] as const).map((v) => (
            <label key={v} className={`a-segmented__opt ${view === v ? 'is-on' : ''}`} title={v === 'grid' ? 'Kapak ızgarası' : 'Liste'}>
              <input type="radio" name="ai-view" value={v} checked={view === v} onChange={() => setView(v)} />
              <Icon name={v} size={16} />
              <span className="a-sr">{v === 'grid' ? 'Kapak ızgarası' : 'Liste'}</span>
            </label>
          ))}
        </div>
        <span className="a-mono a-faint a-toolbar__count">
          {String(filtered.length).padStart(2, '0')} / {String(items.length).padStart(2, '0')}
        </span>
      </div>

      {isFiltered ? (
        <p className="a-hint">Filtre açıkken sıralama kapalı — sıralamak için aramayı ve filtreyi temizleyin.</p>
      ) : null}

      {filtered.length === 0 ? (
        <EmptyState title="Eşleşen iş yok">Aramayı kısaltın ya da tür filtresini “Tümü” yapın.</EmptyState>
      ) : (
        <SortableList
          key={view}
          label="AI çalışmalar"
          items={filtered}
          getId={(w) => w._id}
          getRank={(w) => w.orderRank}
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

function OrderControls({ name, c }: { name: string; c: SortableItemControls }) {
  const label = name || 'İş';
  return (
    <div className="a-ordercontrols">
      <button type="button" className="a-iconbtn a-tile__handle" aria-label={`${label}: sürükleyerek sırala`} {...c.handleProps}>
        <Icon name="drag" size={16} />
      </button>
      <button type="button" className="a-iconbtn" aria-label={`${label}: yukarı taşı`} disabled={!c.moveUp} onClick={c.moveUp}>
        <Icon name="up" size={16} />
      </button>
      <button type="button" className="a-iconbtn" aria-label={`${label}: aşağı taşı`} disabled={!c.moveDown} onClick={c.moveDown}>
        <Icon name="down" size={16} />
      </button>
    </div>
  );
}
