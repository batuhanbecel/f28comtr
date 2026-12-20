import Link from 'next/link';
import type { ReactNode } from 'react';
import { Tile } from '@/components/gallery/Tile';
import type { CreditPerson } from '@/lib/aiPoweredWorks';
import { coverSizes, type CoverSlot } from '@/lib/imageSizes';

export interface CaseMetaItem {
  label: string;
  value: ReactNode;
}

interface CaseRailProps {
  back: { href: string; label: string };
  /** Brand above the title — omit when the title already is the brand. */
  eyebrow?: string;
  title: string;
  description?: string;
  meta: CaseMetaItem[];
  tags?: string[];
  children?: ReactNode;
}

/**
 * Work info: from 1024px a sticky left rail (back link, brand, title, intro,
 * credits, tags); below that a compact block that sits under the opening
 * image. Server component.
 */
export function CaseRail({ back, eyebrow, title, description, meta, tags, children }: CaseRailProps) {
  return (
    <aside className="case-rail">
      <div className="case-rail__inner">
        <Link href={back.href} prefetch={false} className="section-label transition-opacity duration-ui hover:opacity-100">
          ← {back.label}
        </Link>
        {eyebrow ? <p className="case-rail__eyebrow">{eyebrow}</p> : null}
        <h1 className="heading-section case-rail__title">{title}</h1>
        {description ? (
          <p className="body-text text-muted-body whitespace-pre-line case-rail__intro">{description}</p>
        ) : null}
        {meta.length > 0 ? (
          <dl className="case-meta">
            {meta.map((item) => (
              <div key={item.label} className="case-meta__item">
                <dt>{item.label}</dt>
                <dd>{item.value}</dd>
              </div>
            ))}
          </dl>
        ) : null}
        {tags?.length ? (
          <ul className="tag-list">
            {tags.map((tag) => (
              <li key={tag}>{tag}</li>
            ))}
          </ul>
        ) : null}
        {children}
      </div>
    </aside>
  );
}

/** Rail + gallery. Below 1024px the first gallery image is ordered above the rail (CSS). */
export function CaseLayout({ children }: { children: ReactNode }) {
  return <div className="case-layout">{children}</div>;
}

/** Linked artist names. */
export function CasePeople({ people }: { people: CreditPerson[] }) {
  return (
    <>
      {people.map((p, i) => (
        <span key={`${p.fullName}-${i}`}>
          {i > 0 ? ', ' : null}
          {p.slug ? (
            <Link href={`/${p.slug}`} className="hover-line">
              {p.fullName}
            </Link>
          ) : (
            p.fullName
          )}
        </span>
      ))}
    </>
  );
}

export interface CaseMoreWork {
  href: string;
  src: string;
  alt: string;
  brand: string;
  title?: string;
}

interface CaseMoreProps {
  title: string;
  all: { href: string; label: string };
  /** Every other work in browsing order, starting right after this one and wrapping around. */
  works: CaseMoreWork[];
  /** Optional order for the tiles between previous and next (e.g. same category first). */
  rank?: (work: CaseMoreWork) => number;
  labels: { next: string; prev: string };
}

const fullTitle = (work: CaseMoreWork) => (work.title ? `${work.brand} — ${work.title}` : work.brand);

/** Box sizes of `.case-more__grid` tiles — keep in step with globals.css. */
const MORE_NEXT_SLOTS: CoverSlot[] = [
  { media: '(max-width: 767px)', width: 100, height: 125 },
  { media: '(max-width: 1023px)', width: 100, height: 66.7 },
  { width: 50, height: 50 },
];
const MORE_NEXT_ALONE_SLOTS: CoverSlot[] = [
  { media: '(max-width: 767px)', width: 100, height: 125 },
  { media: '(max-width: 1023px)', width: 100, height: 66.7 },
  { width: 100, height: 56.25 },
];
const MORE_SMALL_SLOTS: CoverSlot[] = [
  { media: '(max-width: 1023px)', width: 50, height: 50 },
  { width: 25, height: 25 },
];
/** Spans both small columns when the count leaves a gap; half the page tall at most. */
const MORE_WIDE_SLOTS: CoverSlot[] = [
  { media: '(max-width: 1023px)', width: 100, height: 66.7 },
  { width: 50, height: 50 },
];

/**
 * End of a work page, one block: the next work large on the right, the previous
 * one and up to three more beside it. Replaces a strip, a previous link and a
 * full-bleed cover stacked on top of each other.
 */
export function CaseMore({ title, all, works, rank, labels }: CaseMoreProps) {
  const [next, ...rest] = works;
  if (!next) return null;

  // With two works in total, the next one is also the previous one
  const prev = rest.at(-1);
  const between = rest.slice(0, -1);
  if (rank) between.sort((a, b) => rank(a) - rank(b));
  const small = prev ? [prev, ...between.slice(0, 3)] : [];
  // 1 or 3 small tiles: the first one fills the gap. 2: both run wide on desktop.
  const isWide = (i: number) => (small.length % 2 === 1 && i === 0) || small.length === 2;

  return (
    <nav aria-labelledby="case-more-title" className="case-more">
      <div className="case-more__head">
        <h2 id="case-more-title" className="case-more__title">
          {title}
        </h2>
        <Link href={all.href} className="g-link hover-line case-more__all">
          {all.label}
          <span aria-hidden> →</span>
        </Link>
      </div>
      <ul className="case-more__grid" data-small={small.length}>
        <li className="case-more__next">
          <Tile
            href={next.href}
            src={next.src}
            alt={next.alt}
            sizes={coverSizes(next.src, small.length ? MORE_NEXT_SLOTS : MORE_NEXT_ALONE_SLOTS)}
            title={fullTitle(next)}
            meta={`${labels.next} →`}
            ratio="auto"
            showCredit
          />
        </li>
        {small.map((work, i) => (
          <li key={work.href} className="case-more__small">
            <Tile
              href={work.href}
              src={work.src}
              alt={work.alt}
              sizes={coverSizes(work.src, isWide(i) ? MORE_WIDE_SLOTS : MORE_SMALL_SLOTS)}
              title={work === prev ? fullTitle(work) : work.title || work.brand}
              meta={work === prev ? `← ${labels.prev}` : work.title ? work.brand : undefined}
              ratio="auto"
              showCredit
            />
          </li>
        ))}
      </ul>
    </nav>
  );
}

interface CaseCtaProps {
  label: string;
  heading: string;
  action: string;
  href: string;
}

/**
 * The ask, right where a brand finishes the work — the site footer drops its
 * own copy of this block on work pages so the page does not say it twice.
 */
export function CaseCta({ label, heading, action, href }: CaseCtaProps) {
  return (
    <section className="case-cta">
      <div className="case-cta__inner">
        <div className="case-cta__copy">
          <span className="section-label">{label}</span>
          <p className="case-cta__heading">{heading}</p>
        </div>
        <Link href={href} className="case-cta__action">
          {action}
          <span aria-hidden>→</span>
        </Link>
      </div>
    </section>
  );
}
