/**
 * "Hakkımızda" page copy — client-safe types and the field-by-field resolver.
 *
 * The Sanity singleton `aboutPageCopy` (sanity/schemas/aboutPageCopy.ts) holds
 * both languages; the page passes the raw document to its client sections so a
 * language switch resolves locally. Every empty field falls back to today's
 * value: the translations for text, the Prodüksiyon Sayfası figures for the
 * numbers and the live photographer count for "Sanatçı". With no document the
 * page renders exactly as before the CMS fields existed.
 */

import { translations, type Lang } from '@/lib/translations';

export type AboutLocalized = { en?: string | null; tr?: string | null } | null | undefined;

export interface AboutPageDoc {
  sectionLabel?: AboutLocalized;
  heading?: AboutLocalized;
  description?: AboutLocalized;
  statsLabel?: AboutLocalized;
  statsHeading?: AboutLocalized;
  stats?: {
    projectsValue?: string | null;
    projectsLabel?: AboutLocalized;
    brandsValue?: string | null;
    brandsLabel?: AboutLocalized;
    artistsValue?: string | null;
    artistsLabel?: AboutLocalized;
    sinceYear?: string | null;
    sinceLabel?: AboutLocalized;
  } | null;
  clientsLabel?: AboutLocalized;
  clientsHeading?: AboutLocalized;
  partnersLabel?: AboutLocalized;
  partnersHeading?: AboutLocalized;
}

/** GROQ projection for the singleton (only the fields the page renders). */
export const ABOUT_PAGE_PROJECTION = `{
  sectionLabel, heading, description, statsLabel, statsHeading,
  stats{ projectsValue, projectsLabel, brandsValue, brandsLabel, artistsValue, artistsLabel, sinceYear, sinceLabel },
  clientsLabel, clientsHeading, partnersLabel, partnersHeading
}`;

/** Studio figures used today when the About fields are empty (Prodüksiyon Sayfası → İstatistikler). */
export interface AboutStatsFallback {
  stats: { projects: string; brands: string };
  statsValues: { projects: string; brands: string; sinceYear: string };
}

export interface AboutStatItem {
  value: string;
  label: string;
}

export interface AboutCopy {
  hero: { label: string; title: string; description: string };
  statsLabel: string;
  statsHeading: string;
  stats: AboutStatItem[];
  clientsLabel: string;
  clientsHeading: string;
  partnersLabel: string;
  partnersHeading: string;
}

/** Hard-coded today in components/AboutStats.tsx. */
const STAT_LABELS: Record<Lang, { artists: string; since: string }> = {
  tr: { artists: 'Sanatçı', since: 'Kuruluş, İstanbul' },
  en: { artists: 'Artists', since: 'Founded in Istanbul' },
};

/** The editor's text for this language, trimmed; undefined when empty (no cross-language fallback). */
export function pickLang(value: AboutLocalized, lang: Lang): string | undefined {
  const v = value?.[lang];
  return typeof v === 'string' && v.trim() !== '' ? v : undefined;
}

const plain = (v: string | null | undefined): string | undefined =>
  typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined;

export type AboutBrandsCopy = Pick<AboutCopy, 'clientsLabel' | 'clientsHeading' | 'partnersLabel' | 'partnersHeading'>;

/** Logo-wall labels only (components/LocalizedAboutBrands.tsx). */
export function resolveAboutBrands(doc: AboutPageDoc | null | undefined, lang: Lang): AboutBrandsCopy {
  const t = translations[lang].about;
  const d = doc ?? {};
  return {
    clientsLabel: pickLang(d.clientsLabel, lang) ?? t.whoWeWorkWith,
    clientsHeading: pickLang(d.clientsHeading, lang) ?? t.clientsHeading,
    partnersLabel: pickLang(d.partnersLabel, lang) ?? t.collaborationsLabel,
    partnersHeading: pickLang(d.partnersHeading, lang) ?? t.partnerAgencies,
  };
}

export function resolveAboutCopy(
  doc: AboutPageDoc | null | undefined,
  lang: Lang,
  fallback: { production: AboutStatsFallback; photographerCount: number },
): AboutCopy {
  const t = translations[lang].about;
  const d = doc ?? {};
  const s = d.stats ?? {};
  const { production, photographerCount } = fallback;

  return {
    hero: {
      label: pickLang(d.sectionLabel, lang) ?? t.sectionLabel,
      title: pickLang(d.heading, lang) ?? t.heading,
      description: pickLang(d.description, lang) ?? t.description,
    },
    statsLabel: pickLang(d.statsLabel, lang) ?? t.statsLabel,
    statsHeading: pickLang(d.statsHeading, lang) ?? t.statsHeading,
    // Same order as before: projects, brands, artists, founding year.
    stats: [
      {
        value: plain(s.projectsValue) ?? production.statsValues.projects,
        label: pickLang(s.projectsLabel, lang) ?? production.stats.projects,
      },
      {
        value: plain(s.brandsValue) ?? production.statsValues.brands,
        label: pickLang(s.brandsLabel, lang) ?? production.stats.brands,
      },
      {
        value: plain(s.artistsValue) ?? String(photographerCount),
        label: pickLang(s.artistsLabel, lang) ?? STAT_LABELS[lang].artists,
      },
      {
        value: plain(s.sinceYear) ?? production.statsValues.sinceYear,
        label: pickLang(s.sinceLabel, lang) ?? STAT_LABELS[lang].since,
      },
    ],
    ...resolveAboutBrands(doc, lang),
  };
}
