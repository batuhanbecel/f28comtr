'use client';

import { useLanguage } from '@/context/LanguageContext';
import { BlockHead } from '@/components/gallery/BlockHead';
import { ScrollReveal } from '@/components/ScrollReveal';
import { resolveAboutCopy, type AboutPageDoc, type AboutStatsFallback } from '@/lib/aboutPage.shared';

interface AboutStatsProps {
  photographerCount: number;
  /** Studio-wide figures edited in the CMS (projects, brands, founding year) — used when About leaves them empty. */
  production: AboutStatsFallback;
  /** Studio "Hakkımızda Sayfası" (both languages); empty fields keep today's copy. */
  about?: AboutPageDoc | null;
}

/** The one place the studio's numbers live — large figures on hairlines. */
export function AboutStats({ photographerCount, production, about }: AboutStatsProps) {
  const { lang } = useLanguage();

  // Client and partner counts were logo counts (18+ clients next to 150+ brands);
  // the logo walls below already show them
  const copy = resolveAboutCopy(about, lang, { production, photographerCount });

  return (
    <section className="g-section" aria-labelledby="about-stats-title">
      <BlockHead id="about-stats-title" label={copy.statsLabel} title={copy.statsHeading} />
      <div className="g-inner">
        <dl className="about-stats__grid">
          {copy.stats.map((stat, i) => (
            <ScrollReveal key={`${i}-${stat.label}`} delay={i * 0.05} className="about-stats__item">
              <dt className="about-stats__label">{stat.label}</dt>
              <dd className="about-stats__value">{stat.value}</dd>
            </ScrollReveal>
          ))}
        </dl>
      </div>
    </section>
  );
}
