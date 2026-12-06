import Link from 'next/link';
import type { ReactNode } from 'react';
import { Tile } from '@/components/gallery/Tile';
import type { CreditPerson } from '@/lib/aiPoweredWorks';
import { coverSizes } from '@/lib/imageSizes';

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

interface NextWorkProps {
  ariaLabel: string;
  next: { href: string; title: string; label: string; imageSrc: string; imageAlt: string };
  prev?: { href: string; title: string; label: string } | null;
}

/** End of a work page: the next work's cover, full bleed, so browsing flows on. */
export function NextWork({ ariaLabel, next, prev }: NextWorkProps) {
  return (
    <nav aria-label={ariaLabel} className="case-next">
      {prev ? (
        <div className="g-inner case-next__prev">
          <Link href={prev.href} className="g-link hover-line">
            ← {prev.label}: {prev.title}
          </Link>
        </div>
      ) : null}
      <Tile
        href={next.href}
        src={next.imageSrc}
        alt={next.imageAlt}
        sizes={coverSizes(next.imageSrc, [
          { media: '(max-width: 767px)', width: 100, height: 125 },
          { width: 100, height: 56.25 },
        ])}
        title={next.title}
        meta={`${next.label} →`}
        ratio="auto"
        showCredit
        className="case-next__tile"
      />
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
    <section className="g-section case-cta">
      <div className="g-inner case-cta__inner">
        <span className="section-label">{label}</span>
        <p className="case-cta__heading">{heading}</p>
        <Link href={href} className="case-cta__action">
          {action}
          <span aria-hidden> →</span>
        </Link>
      </div>
    </section>
  );
}
