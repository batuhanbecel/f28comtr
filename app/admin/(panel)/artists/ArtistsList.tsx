'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';

import Image from '@/components/Image';
import type { ArtistListItem } from '@/lib/admin/artist.shared';
import { ARTIST_ROLE_STUDIO_LABELS, ARTIST_ROLES, formatRoles, type ArtistRole } from '@/lib/artistRoles';
import { toNameCase } from '@/lib/displayCase';
import { coverSizes, type CoverSlot } from '@/lib/imageSizes';

import { ButtonLink } from '../../_ui/Button';
import { EmptyState } from '../../_ui/EmptyState';
import { Icon } from '../../_ui/Icon';
import { SortableList, type SortableItemControls } from '../../_ui/SortableList';
import { StatusBadge } from '../../_ui/StatusBadge';
import { useToast } from '../../_ui/Toast';
import { setArtistOrder } from './actions';
import { OrderControls } from './OrderControls';

/** Grid tiles are 4:5 object-cover; columns: 2 / 3 / 4 / 5 (see .a-worksgrid). */
const GRID_SLOTS: CoverSlot[] = [
  { media: '(max-width: 767px)', width: 50, height: 62.5 },
  { media: '(max-width: 1279px)', width: 34, height: 42.5 },
  { media: '(max-width: 1679px)', width: 22, height: 27.5 },
  { width: 18, height: 22.5 },
];
const ROW_SLOTS: CoverSlot[] = [{ width: 56, height: 70, unit: 'px' }];
const fold = (s: string) => s.toLocaleLowerCase('tr');

export function ArtistsList({ initial }: { initial: ArtistListItem[] }) {
  const toast = useToast();
  const [items, setItems] = useState(initial);
  const [query, setQuery] = useState('');
  const [role, setRole] = useState<'all' | ArtistRole>('all');
  const [view, setView] = useState<'grid' | 'list'>('grid');

  const filtered = useMemo(() => {
    const q = fold(query.trim());
    return items.filter((a) => (role === 'all' || a.roles.includes(role)) && (!q || fold(`${a.fullName} ${a.slug}`).includes(q)));
  }, [items, query, role]);
  const isFiltered = filtered.length !== items.length;

  const onReorder = async (next: ArtistListItem[], moved: { id: string; rank?: string }) => {
    if (!moved.rank) return;
    const res = await setArtistOrder(moved.id, moved.rank);
    if (!res.ok) {
      toast.error(res.error ?? 'Sıralama kaydedilemedi.');
      throw new Error(res.error);
    }
    setItems(next.map((a) => (a._id === moved.id ? { ...a, orderRank: moved.rank! } : a)));
  };

  if (items.length === 0) {
    return (
      <EmptyState
        title="Henüz sanatçı yok"
        action={
          <ButtonLink href="/admin/artists/new" icon="plus" variant="primary">
            İlk sanatçıyı ekle
          </ButtonLink>
        }
      >
        Sanatçı ekleyin; kapak görseli ve slug ile yayınlanınca portfolyolar sayfasında görünür.
      </EmptyState>
    );
  }

  const nameOf = (a: ArtistListItem) => (a.fullName ? toNameCase(a.fullName) : 'İsimsiz');
  const metaOf = (a: ArtistListItem) => formatRoles(a.roles, ARTIST_ROLE_STUDIO_LABELS);

  const renderGrid = (a: ArtistListItem, c: SortableItemControls) => (
    <article className={`a-workcard ${c.isDragging ? 'is-dragging' : ''}`}>
      <Link href={`/admin/artists/${a._id}`} className="a-workcard__media" aria-label={`${nameOf(a)} düzenle`}>
        {a.thumb ? (
          <Image src={a.thumb} alt="" fill sizes={coverSizes(a.thumb, GRID_SLOTS)} className="a-cover" />
        ) : (
          <span className="a-workcard__noimg">
            <Icon name="image" /> Kapak yok
          </span>
        )}
        <span className="a-tile__index a-mono">{String(c.index + 1).padStart(2, '0')}</span>
      </Link>
      <div className="a-workcard__body">
        <div className="a-workcard__text">
          <p className="a-workcard__brand">{nameOf(a)}</p>
          <p className="a-workcard__meta">{[metaOf(a), `${a.imageCount} görsel`].join(' · ')}</p>
          <StatusBadge status={a.status} />
        </div>
        {!c.disabled ? <OrderControls name={nameOf(a)} c={c} /> : null}
      </div>
    </article>
  );

  const renderRow = (a: ArtistListItem, c: SortableItemControls) => (
    <div className={`a-workrow ${c.isDragging ? 'is-dragging' : ''}`}>
      <span className="a-mono a-faint a-workrow__n">{String(c.index + 1).padStart(2, '0')}</span>
      <span className="a-workrow__thumb">
        {a.thumb ? <Image src={a.thumb} alt="" fill sizes={coverSizes(a.thumb, ROW_SLOTS)} className="a-cover" /> : null}
      </span>
      <Link href={`/admin/artists/${a._id}`} className="a-workrow__main">
        <span className="a-workcard__brand">{nameOf(a)}</span>
        <span className="a-workcard__meta">{metaOf(a)}</span>
      </Link>
      <span className="a-mono a-faint a-workrow__count">{a.imageCount} görsel</span>
      <StatusBadge status={a.status} />
      {!c.disabled ? <OrderControls name={nameOf(a)} c={c} /> : null}
    </div>
  );

  return (
    <div className="a-stack-lg">
      <div className="a-toolbar" role="search">
        <div className="a-combo a-toolbar__search">
          <Icon name="search" size={16} className="a-combo__icon" />
          <input
            className="a-input a-combo__input"
            placeholder="İsim ya da slug ara"
            aria-label="Sanatçılarda ara"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div className="a-segmented" role="radiogroup" aria-label="Görev filtresi">
          {[{ value: 'all', label: 'Tümü' }, ...ARTIST_ROLES.map((r) => ({ value: r, label: ARTIST_ROLE_STUDIO_LABELS[r] }))].map((opt) => (
            <label key={opt.value} className={`a-segmented__opt ${role === opt.value ? 'is-on' : ''}`}>
              <input type="radio" name="artist-role" value={opt.value} checked={role === opt.value} onChange={() => setRole(opt.value as 'all' | ArtistRole)} />
              {opt.label}
            </label>
          ))}
        </div>
        <div className="a-segmented" role="radiogroup" aria-label="Görünüm">
          {(['grid', 'list'] as const).map((v) => (
            <label key={v} className={`a-segmented__opt ${view === v ? 'is-on' : ''}`} title={v === 'grid' ? 'Kapak ızgarası' : 'Liste'}>
              <input type="radio" name="artist-view" value={v} checked={view === v} onChange={() => setView(v)} />
              <Icon name={v} size={16} />
              <span className="a-sr">{v === 'grid' ? 'Kapak ızgarası' : 'Liste'}</span>
            </label>
          ))}
        </div>
        <span className="a-mono a-faint a-toolbar__count">
          {String(filtered.length).padStart(2, '0')} / {String(items.length).padStart(2, '0')}
        </span>
      </div>

      {isFiltered ? <p className="a-hint">Filtre açıkken sıralama kapalı — sıralamak için aramayı ve filtreyi temizleyin.</p> : null}

      {filtered.length === 0 ? (
        <EmptyState title="Eşleşen sanatçı yok">Aramayı kısaltın ya da görev filtresini “Tümü” yapın.</EmptyState>
      ) : (
        <SortableList
          key={view}
          label="Sanatçılar"
          items={filtered}
          getId={(a) => a._id}
          getRank={(a) => a.orderRank}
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
