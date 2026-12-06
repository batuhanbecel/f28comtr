'use client';

import { Tile } from '@/components/gallery/Tile';
import { useLanguage } from '@/context/LanguageContext';
import { formatRoles } from '@/lib/artistRoles';
import type { Photographer } from '@/lib/data';
import { coverSizes, type CoverSlot } from '@/lib/imageSizes';
import { ViewTransition } from '@/lib/ViewTransition';

/** Columns per breakpoint — keep in sync with the inline vars below. */
const COLS = { sm: 2, md: 2, lg: 5 } as const;
/** A cell is a 3:4 portrait; a tile that spans n cells keeps that row height. */
const CELL_RATIO = 3 / 4;

/**
 * How each item sits in the last row. A roster rarely divides evenly, and an
 * edge-to-edge grid that ends with four empty cells reads as a page that
 * failed to load. One or two orphans are widened to close the row; a single
 * orphan with a wide gap is centred instead, because stretching a portrait
 * across four columns would crop the person out of it.
 */
function lastRowFill(count: number, cols: number): { spans: number[]; start: number } {
  const spans = Array.from({ length: count }, () => 1);
  const remainder = count % cols;
  if (count === 0 || remainder === 0) return { spans, start: 1 };
  const gap = cols - remainder;
  const firstOrphan = count - remainder;
  if (gap <= remainder) {
    // Widen `gap` of the orphans to two cells each — the row closes exactly.
    for (let i = 0; i < gap; i += 1) spans[firstOrphan + i] = 2;
    return { spans, start: 1 };
  }
  return { spans, start: Math.floor(gap / 2) + 1 };
}

/** `sizes` for a tile spanning `span` of `cols` columns, cropped to the row height. */
function slotFor(span: number, cols: number, media?: string): CoverSlot {
  const width = (span * 100) / cols;
  return { media, width, height: (100 / cols) / CELL_RATIO };
}

/** Edge-to-edge portrait grid for /portfolios — names always visible. */
export function ArtistGrid({ photographers }: { photographers: Photographer[] }) {
  const { t } = useLanguage();
  if (photographers.length === 0) return null;

  const count = photographers.length;
  const fill = {
    sm: lastRowFill(count, COLS.sm),
    md: lastRowFill(count, COLS.md),
    lg: lastRowFill(count, COLS.lg),
  };

  return (
    <ul
      className="bleed-grid bleed-grid--fill"
      style={
        {
          '--cols-sm': COLS.sm,
          '--cols-md': COLS.md,
          '--cols-lg': COLS.lg,
          '--start-sm': fill.sm.start,
          '--start-md': fill.md.start,
          '--start-lg': fill.lg.start,
        } as React.CSSProperties
      }
    >
      {photographers.map((p, i) => {
        const spanSm = fill.sm.spans[i];
        const spanMd = fill.md.spans[i];
        const spanLg = fill.lg.spans[i];
        // Only the first item of a centred last row carries the offset.
        const startsRow = {
          sm: i === count - (count % COLS.sm || COLS.sm),
          md: i === count - (count % COLS.md || COLS.md),
          lg: i === count - (count % COLS.lg || COLS.lg),
        };
        return (
          <li
            key={p.id}
            className={[
              startsRow.sm ? 'starts-last-sm' : '',
              startsRow.md ? 'starts-last-md' : '',
              startsRow.lg ? 'starts-last-lg' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            style={
              { '--span-sm': spanSm, '--span-md': spanMd, '--span-lg': spanLg } as React.CSSProperties
            }
          >
            <Tile
              href={`/${p.id}`}
              src={p.preview}
              alt={p.fullName}
              sizes={coverSizes(p.preview, [
                slotFor(spanSm, COLS.sm, '(max-width: 767px)'),
                slotFor(spanMd, COLS.md, '(max-width: 1279px)'),
                slotFor(spanLg, COLS.lg),
              ])}
              title={p.fullName}
              meta={formatRoles(p.roles, t.titleMap)}
              ratio="calc(3 * var(--span, 1)) / 4"
              eager={i < 5}
              showCredit
              className="artist-tile"
              wrapImage={(image) => <ViewTransition name={`photographer-${p.id}`}>{image}</ViewTransition>}
            />
          </li>
        );
      })}
    </ul>
  );
}
