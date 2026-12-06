'use client';

import type { ReactNode } from 'react';
import Image from '@/components/Image';
import { HeroReveal } from '@/components/HeroReveal';
import { coverSizes } from '@/lib/imageSizes';
import { DisplayCase } from '@/components/DisplayCase';
import { translations, type Lang } from '@/lib/translations';

export type EditorialHeroPage = 'production' | 'aiPowered' | 'aiPoweredPortfolio' | 'about' | 'portfolios' | 'contact';

interface EditorialPageHeroProps {
  page: EditorialHeroPage;
  /** Server-resolved language — avoids hydration mismatch vs context default. */
  lang: Lang;
  /** When set, overrides translation defaults (e.g. Redis-backed page copy). */
  heroCopy?: { label: string; title: string; description?: string };
  /**
   * Work behind the page title. Every index page opens on real work, so a
   * brand sees what we make before it reads what we say. Omitted → the page
   * falls back to the flat editorial header.
   */
  backdrop?: { src: string; alt: string } | null;
  children?: ReactNode;
  scrollSnap?: boolean;
  showScroll?: boolean;
  className?: string;
}

/**
 * The shared page header for every index page. With `backdrop` it is a
 * full-bleed frame of real work with the title over it; without one it falls
 * back to the flat editorial header (same copy, same type scale).
 */
export function EditorialPageHero({
  page,
  lang,
  heroCopy,
  backdrop,
  children,
  scrollSnap = false,
  showScroll = true,
  className = '',
}: EditorialPageHeroProps) {
  const t = translations[lang];

  const builtInCopy: { label: string; title: string; description?: string } = {
    production: {
      label: t.production.sectionLabel,
      title: t.production.heading,
      description: t.production.description,
    },
    aiPowered: {
      label: t.aiPowered.sectionLabel,
      title: t.aiPowered.heading,
      description: t.aiPowered.description,
    },
    aiPoweredPortfolio: {
      label: t.aiPoweredPortfolio.sectionLabel,
      title: t.aiPoweredPortfolio.heading,
      description: t.aiPoweredPortfolio.description,
    },
    about: {
      label: t.about.sectionLabel,
      title: t.about.heading,
      description: t.about.description,
    },
    portfolios: {
      label: t.portfolios.sectionLabel,
      title: t.portfolios.heading,
    },
    contact: {
      label: t.contact.sectionLabel,
      title: t.contact.heading,
      description: t.contact.description,
    },
  }[page];

  const copy = heroCopy ?? builtInCopy;

  // Compact, left-aligned editorial header: title left, intro right on wide screens.
  // `scrollSnap` / `showScroll` are accepted for call-site compatibility but no longer used.
  void scrollSnap;
  void showScroll;

  const inner = (
    <HeroReveal className="editorial-hero__inner">
      <div className="editorial-hero__title">
        {copy.label ? <span className="section-label">{copy.label}</span> : null}
        <h1 className="heading-hero" style={{ whiteSpace: 'pre-line' }}>
          <DisplayCase>{copy.title}</DisplayCase>
        </h1>
      </div>
      {copy.description ? (
        <p className="editorial-hero__intro body-text text-muted-body">{copy.description}</p>
      ) : null}
      {children ? <div className="editorial-hero__extra">{children}</div> : null}
    </HeroReveal>
  );

  if (!backdrop?.src) {
    return <section className={`editorial-hero ${className}`.trim()}>{inner}</section>;
  }

  return (
    <section className={`editorial-hero editorial-hero--work ${className}`.trim()}>
      <div className="editorial-hero__media" aria-hidden={false}>
        <Image
          src={backdrop.src}
          alt={backdrop.alt}
          fill
          sizes={coverSizes(backdrop.src, [
            { media: '(max-width: 767px)', width: 100, height: 112 },
            { width: 100, height: 72 },
          ])}
          loading="eager"
          fetchPriority="high"
          quality={85}
          className="object-cover"
        />
        <div className="editorial-hero__scrim" aria-hidden />
      </div>
      {inner}
    </section>
  );
}
