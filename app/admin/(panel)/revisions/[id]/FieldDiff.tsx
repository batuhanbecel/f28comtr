import Image from '@/components/Image';
import {
  sideSegments,
  type ArrayChange,
  type ArrayItemSummary,
  type FieldChange,
  type ImageChange,
  type ImageSide,
  type WordSegment,
} from '@/lib/admin/diff';
import { assetUrl } from '@/lib/admin/image';

/**
 * One side ("before" = the compared document, "after" = the selected
 * revision) of a field change. Server component: no client JS.
 */

type Side = 'before' | 'after';

export interface DiffContext {
  /** Reference id → document label. */
  refLabels: Record<string, string>;
  /** Wording for items only one side has, e.g. 'Kaldırılacak' / 'Eklenecek'. */
  onlyBefore: string;
  onlyAfter: string;
}

const EMPTY = <span className="a-faint">—</span>;

function Words({ segments, side }: { segments: WordSegment[]; side: Side }) {
  const shown = sideSegments(segments, side);
  if (shown.length === 0 || shown.every((s) => !s.text)) return EMPTY;
  return (
    <span className="rv-words">
      {shown.map((s, i) =>
        s.op === 'del' ? (
          <del key={i} className="rv-w rv-w--del">
            {s.text}
          </del>
        ) : s.op === 'add' ? (
          <ins key={i} className="rv-w rv-w--add">
            {s.text}
          </ins>
        ) : (
          <span key={i}>{s.text}</span>
        ),
      )}
    </span>
  );
}

function Thumb({ assetRef, alt }: { assetRef: string | undefined | null; alt: string }) {
  const src = assetUrl(assetRef);
  if (!src) return <span className="rv-thumb rv-thumb--empty" aria-hidden="true" />;
  return (
    <span className="rv-thumb">
      {/* object-contain inside a 56px box: never wider than 56px, so sizes="56px" stays sharp */}
      <Image src={src} alt={alt} fill sizes="56px" loading="lazy" className="rv-thumb__img" />
    </span>
  );
}

const DETAIL_LABELS: Record<ImageChange['details'][number], string> = {
  crop: 'kırpma',
  hotspot: 'odak noktası',
  alt: 'alt metin',
};

function ImageCell({ image, change, side }: { image: ImageSide | null; change: ImageChange; side: Side }) {
  if (!image) return EMPTY;
  return (
    <span className="rv-image">
      <Thumb assetRef={image.ref} alt={image.alt || (side === 'before' ? 'Şimdiki görsel' : 'Bu sürümdeki görsel')} />
      <span className="rv-image__meta">
        {image.alt ? <span>{image.alt}</span> : <span className="a-faint">Alt metin yok</span>}
        {side === 'after' && change.details.length > 0 ? (
          <span className="a-hint">Farklı: {change.details.map((d) => DETAIL_LABELS[d]).join(', ')}</span>
        ) : null}
      </span>
    </span>
  );
}

function itemLabel(item: ArrayItemSummary, ctx: DiffContext): string {
  if (item.kind === 'reference') return (item.ref && ctx.refLabels[item.ref]) || item.ref || 'Referans';
  if (item.kind === 'image') return item.text || 'Görsel';
  return item.text || 'Öğe';
}

function Items({
  items,
  more,
  tone,
  caption,
  ctx,
}: {
  items: ArrayItemSummary[];
  more: number;
  tone: 'del' | 'add';
  caption: string;
  ctx: DiffContext;
}) {
  if (items.length === 0) return null;
  const images = items.filter((i) => i.kind === 'image');
  const rest = items.filter((i) => i.kind !== 'image');
  return (
    <div className={`rv-items rv-items--${tone}`}>
      <p className="rv-items__caption">
        {caption} <span className="a-mono">{items.length + more}</span>
      </p>
      {images.length > 0 ? (
        <ul className="rv-items__thumbs">
          {images.map((item) => (
            <li key={item.id}>
              <Thumb assetRef={item.ref} alt={`${caption}: ${item.text || 'görsel'}`} />
            </li>
          ))}
        </ul>
      ) : null}
      {rest.length > 0 ? (
        <ul className="rv-items__list">
          {rest.map((item) => (
            <li key={item.id}>{tone === 'del' ? <del>{itemLabel(item, ctx)}</del> : <ins>{itemLabel(item, ctx)}</ins>}</li>
          ))}
        </ul>
      ) : null}
      {more > 0 ? <p className="a-hint">ve {more} tane daha</p> : null}
    </div>
  );
}

function ArrayCell({ change, side, ctx }: { change: ArrayChange; side: Side; ctx: DiffContext }) {
  const count = side === 'before' ? change.beforeCount : change.afterCount;
  const notes: string[] = [];
  if (side === 'after') {
    if (change.changedCount > 0) notes.push(`${change.changedCount} ${change.noun} içeriği farklı`);
    if (change.reordered) notes.push('Sıra farklı');
  }
  return (
    <div className="rv-array">
      <span>{count === 0 ? 'boş liste' : `${count} ${change.noun}`}</span>
      {side === 'before' ? (
        <Items items={change.removed} more={change.removedMore} tone="del" caption={ctx.onlyBefore} ctx={ctx} />
      ) : (
        <Items items={change.added} more={change.addedMore} tone="add" caption={ctx.onlyAfter} ctx={ctx} />
      )}
      {notes.length > 0 ? <p className="a-hint">{notes.join(' · ')}</p> : null}
    </div>
  );
}

export function FieldDiffCell({ change, side, ctx }: { change: FieldChange; side: Side; ctx: DiffContext }) {
  switch (change.type) {
    case 'text':
      return <Words segments={change.segments} side={side} />;
    case 'image':
      return <ImageCell image={side === 'before' ? change.before : change.after} change={change} side={side} />;
    case 'reference': {
      const id = side === 'before' ? change.before : change.after;
      if (!id) return EMPTY;
      return <span>{ctx.refLabels[id] ?? <span className="a-mono">{id}</span>}</span>;
    }
    case 'array':
      return <ArrayCell change={change} side={side} ctx={ctx} />;
    case 'value': {
      const text = side === 'before' ? change.before : change.after;
      return text === '—' ? EMPTY : <span className="rv-words">{text}</span>;
    }
  }
}

/** One-line summary for the field column, e.g. "+3 / −1 kelime". */
export function changeSummary(change: FieldChange): string | null {
  if (change.type === 'text') {
    const parts = [change.added ? `+${change.added}` : null, change.removed ? `−${change.removed}` : null].filter(Boolean);
    return parts.length ? `${parts.join(' / ')} kelime` : null;
  }
  if (change.type === 'array') {
    const added = change.added.length + change.addedMore;
    const removed = change.removed.length + change.removedMore;
    const parts = [added ? `+${added}` : null, removed ? `−${removed}` : null].filter(Boolean);
    return parts.length ? `${parts.join(' / ')} ${change.noun}` : change.reordered ? 'sıra' : null;
  }
  return null;
}
