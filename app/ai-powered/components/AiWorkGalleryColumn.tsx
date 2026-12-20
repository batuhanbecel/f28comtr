'use client';

import Image from '@/components/Image';
import { useCallback, useState, type CSSProperties } from 'react';

import { Lightbox } from '@/components/Lightbox';
import { shouldSkipOptimization } from '@/lib/blob';
import { LIGHTBOX_IMAGE_QUALITY } from '@/lib/imageConfig';
import type { AiPoweredWorkImage } from '@/lib/aiPoweredWorks';
import { ViewTransition } from '@/lib/ViewTransition';
import { coverSizes, type CoverSlot } from '@/lib/imageSizes';

/** Wider than this (width / height) runs edge to edge; anything narrower sits in the column. */
const WIDE_ASPECT = 1.6;

/** Info rail from 1024px: `.case-layout` --case-rail = min(32vw, 440px). */
const RAIL = 'min(32vw, 440px)';
/** Full-bleed panoramas: the whole page below 1024px, the gallery beside the rail above. */
const WIDE_SIZES = `(max-width: 1023px) 100vw, calc(100vw - ${RAIL})`;
/** The column runs edge to edge at every width — no gutters to subtract. */
const COLUMN_SIZES = `(max-width: 1023px) 100vw, calc(100vw - ${RAIL})`;
/** The opening frame is cropped (4:5 on phones, 3:2 above), so `sizes` must
 *  cover the crop width, not the box width — see coverSizes(). */
const HERO_SLOTS: CoverSlot[] = [
  { media: '(max-width: 767px)', width: 100, height: 125 },
  { media: '(max-width: 1023px)', width: 100, height: 66.7 },
  { width: 78, height: 52 },
];

type Group =
  | { kind: 'hero'; items: number[] }
  | { kind: 'wide'; items: number[] }
  | { kind: 'mixed'; items: number[] }
  | { kind: 'col'; items: number[] };

/** At most this aspect pairs up — two portraits/squares read as a spread. */
const PAIR_MAX_ASPECT = 1.05;
/** A landscape up to this wide can share a row with a left-over portrait; the
 *  row is justified (one height, widths by aspect). Wider would make it a sliver. */
const MIXED_MAX_ASPECT = 2;

/** One image of a two-image row: its share of the gallery from 768px, `phoneVw` below. */
const rowSizes = (share: number, phoneVw: number) =>
  `(max-width: 767px) ${phoneVw}vw, (max-width: 1023px) ${Math.ceil(share * 100)}vw, calc((100vw - ${RAIL}) * ${share.toFixed(4)})`;

/** A set this uniform has no rhythm of its own, so the template supplies one. */
const UNIFORM_SHARE = 0.6;
/** Aspects within this much of each other count as the same shape. */
const UNIFORM_TOLERANCE = 0.12;
/** Rhythm for a uniform set after the hero: two spreads, then one large accent. */
const UNIFORM_RHYTHM = [2, 2, 1];

const aspectOf = (img: AiPoweredWorkImage) => (img.width && img.height ? img.width / img.height : 0);

/** One portrait/square and one landscape of moderate width — they share a row. */
function isMixedPair(a?: AiPoweredWorkImage, b?: AiPoweredWorkImage): boolean {
  if (!a || !b) return false;
  const low = Math.min(aspectOf(a), aspectOf(b));
  const high = Math.max(aspectOf(a), aspectOf(b));
  return low > 0 && low <= PAIR_MAX_ASPECT && high > PAIR_MAX_ASPECT && high <= MIXED_MAX_ASPECT;
}

/**
 * True when most images share one shape (the 9216×9216 campaign sets). Such a
 * set laid out by aspect alone becomes an even ladder of identical frames, so
 * `groupImages` switches to a fixed rhythm instead.
 */
function isUniformSet(images: AiPoweredWorkImage[]): boolean {
  if (images.length < 5) return false;
  const aspects = images.map(aspectOf).filter((a) => a > 0);
  if (aspects.length < images.length * UNIFORM_SHARE) return false;
  const sorted = [...aspects].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  if (median <= 0) return false;
  const alike = aspects.filter((a) => Math.abs(a - median) / median <= UNIFORM_TOLERANCE).length;
  return alike >= images.length * UNIFORM_SHARE;
}

/**
 * Portraits and squares in pairs; a portrait left over from its run shares a
 * row with the landscape next to it; other landscapes alone in the column and
 * panoramas alone at full width.
 */
function groupByAspect(images: AiPoweredWorkImage[]): Group[] {
  const groups: Group[] = [];
  let pending: number[] = [];
  const flush = () => {
    if (pending.length) groups.push({ kind: 'col', items: pending });
    pending = [];
  };
  const isPortrait = (i: number) => i >= 0 && i < images.length && aspectOf(images[i]) <= PAIR_MAX_ASPECT;
  images.forEach((img, i) => {
    const aspect = aspectOf(img);
    // Portrait, then landscape
    if (pending.length === 1 && isMixedPair(images[pending[0]], img)) {
      groups.push({ kind: 'mixed', items: [pending[0], i] });
      pending = [];
      return;
    }
    // Landscape, then an odd run of portraits: the first one joins the landscape
    const last = groups[groups.length - 1];
    if (last?.items.length === 1 && !isPortrait(i - 1) && isPortrait(i) && isMixedPair(images[last.items[0]], img)) {
      let run = 1;
      while (isPortrait(i + run)) run += 1;
      if (run % 2 === 1) {
        groups[groups.length - 1] = { kind: 'mixed', items: [last.items[0], i] };
        return;
      }
    }
    if (aspect >= WIDE_ASPECT) {
      flush();
      groups.push({ kind: 'wide', items: [i] });
      return;
    }
    if (aspect > PAIR_MAX_ASPECT) {
      flush();
      groups.push({ kind: 'col', items: [i] });
      return;
    }
    pending.push(i);
    if (pending.length === 2) flush();
  });
  flush();
  return groups;
}

/**
 * A uniform set gets the rhythm the images do not have: the first image opens
 * the page cropped wide, then spreads of two alternate with a single large
 * frame, so the scale changes every few screens instead of never. The odd
 * landscape in the set still shares a row with the portrait next to it.
 */
function groupByRhythm(images: AiPoweredWorkImage[]): Group[] {
  const groups: Group[] = [{ kind: 'hero', items: [0] }];
  let i = 1;
  let step = 0;
  while (i < images.length) {
    const mixed = isMixedPair(images[i], images[i + 1]);
    const take = mixed ? 2 : Math.min(UNIFORM_RHYTHM[step % UNIFORM_RHYTHM.length], images.length - i);
    groups.push({ kind: mixed ? 'mixed' : 'col', items: Array.from({ length: take }, (_, k) => i + k) });
    i += take;
    step += 1;
  }
  return groups;
}

function groupImages(images: AiPoweredWorkImage[]): Group[] {
  return isUniformSet(images) ? groupByRhythm(images) : groupByAspect(images);
}

interface AiWorkGalleryColumnProps {
  workSlug: string;
  images: AiPoweredWorkImage[];
  imageAlt: string;
  /** View-transition name prefix — matches the grid card the cover morphs from. */
  transitionPrefix?: string;
}

/**
 * Case-study gallery, edge to edge and gapless. A set of mixed shapes keeps
 * each image's own ratio, with a lone portrait beside its landscape; a uniform
 * set (identical squares) is given a rhythm instead — a cropped opening frame,
 * then spreads of two alternating with one large frame. Every image opens the shared lightbox; the cover carries the
 * view-transition name so it morphs from the grid card.
 */
export function AiWorkGalleryColumn({
  workSlug,
  images,
  imageAlt,
  transitionPrefix = 'ai-work',
}: AiWorkGalleryColumnProps) {
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const open = useCallback((i: number) => setLightboxIndex(i), []);
  const close = useCallback(() => setLightboxIndex(null), []);

  const slides = images.map((img, i) => ({
    src: img.src,
    alt: images.length > 1 ? `${imageAlt} (${i + 1}/${images.length})` : imageAlt,
  }));

  if (images.length === 0) return null;

  /** Rendered aspect; images without stored dimensions are shown as 3:4. */
  const ratioOf = (i: number) => aspectOf(images[i]) || 3 / 4;

  /**
   * `natural` keeps the image's own ratio, `fit` caps a lone frame at the
   * screen height, `hero` crops the opening frame to a landscape so a set of
   * identical squares still opens on a wide image.
   */
  const renderImage = (i: number, sizes: string, mode: 'natural' | 'fit' | 'hero' = 'natural') => {
    const img = images[i];
    const aspect = ratioOf(i);
    const ratio = img.width && img.height ? `${img.width} / ${img.height}` : '3 / 4';
    const node = (
      <Image
        src={img.src}
        alt={slides[i]?.alt ?? imageAlt}
        fill
        sizes={sizes}
        quality={LIGHTBOX_IMAGE_QUALITY}
        loading={i === 0 ? 'eager' : 'lazy'}
        fetchPriority={i === 0 ? 'high' : undefined}
        unoptimized={shouldSkipOptimization(img.src)}
        className="object-cover"
      />
    );
    const style =
      mode === 'hero'
        ? undefined
        : mode === 'fit'
          ? { aspectRatio: ratio, maxWidth: `calc(88svh * ${aspect.toFixed(4)})`, marginInline: 'auto' }
          : ({ aspectRatio: ratio, '--aspect': aspect.toFixed(4) } as CSSProperties);
    return (
      <button
        key={`${img.src}-${i}`}
        id={`case-img-${i}`}
        type="button"
        onClick={() => open(i)}
        aria-label={slides[i]?.alt ?? imageAlt}
        className={`tile relative block w-full cursor-zoom-in${mode === 'hero' ? ' case-gallery__hero' : ''}`}
        style={style}
      >
        {i === 0 ? <ViewTransition name={`${transitionPrefix}-${workSlug}`}>{node}</ViewTransition> : node}
      </button>
    );
  };

  return (
    <div className="case-gallery">
      {groupImages(images).map((group) => {
        if (group.kind === 'hero') {
          return renderImage(group.items[0], coverSizes(images[group.items[0]].src, HERO_SLOTS), 'hero');
        }
        if (group.kind === 'wide') return renderImage(group.items[0], WIDE_SIZES);
        if (group.items.length === 2) {
          // Justified from 768px: one height, widths by aspect. Phones: mixed stacks, a pair stays two up.
          const mixed = group.kind === 'mixed';
          const total = group.items.reduce((sum, i) => sum + ratioOf(i), 0);
          return (
            <div
              key={`row-${group.items[0]}`}
              className={`case-gallery__row ${mixed ? 'case-gallery__row--mixed' : 'case-gallery__row--pair'}`}
            >
              {group.items.map((i) => renderImage(i, rowSizes(ratioOf(i) / total, mixed ? 100 : 50)))}
            </div>
          );
        }
        return (
          <div
            key={`col-${group.items[0]}`}
            className="case-gallery__col"
          >
            {renderImage(group.items[0], COLUMN_SIZES, 'fit')}
          </div>
        );
      })}

      <Lightbox
        slides={slides}
        index={lightboxIndex}
        onClose={close}
        onIndexChange={setLightboxIndex}
      />
    </div>
  );
}
