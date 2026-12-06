import type { Metadata } from 'next';
import { cookies, headers } from 'next/headers';
import { LANG_COOKIE, langFromAcceptLanguage, parseLang } from '@/lib/prefs';
import { getPageSeo, type Photographer, type SeoCopy } from '@/lib/cms';
import { absoluteUrl, getSiteUrl } from '@/lib/siteUrl';
import { translations, type Lang } from '@/lib/translations';
import { rolesPhrase } from '@/lib/artistRoles';
import { sanityFetch } from '@/lib/sanity.fetch';
import { normalizeCanonical, ogImageUrl, resolveCanonical } from '@/lib/seoFields.shared';

const SITE_NAME = 'f/2.8 Production Agency';

export type SeoPageKey =
  | 'home'
  | 'production'
  | 'aiPowered'
  | 'aiPoweredPortfolio'
  | 'portfolios'
  | 'about'
  | 'contact';

export async function getMetadataLang(): Promise<Lang> {
  const cookieStore = await cookies();
  const fromCookie = cookieStore.get(LANG_COOKIE)?.value;
  if (fromCookie) return parseLang(fromCookie);

  const headersList = await headers();
  return langFromAcceptLanguage(headersList.get('accept-language'));
}

export function getSeoCopy(lang: Lang, page: SeoPageKey) {
  return translations[lang].seo[page];
}

export function formatSeoTemplate(
  template: string,
  vars: Record<string, string>,
): string {
  return Object.entries(vars).reduce(
    (acc, [key, value]) => acc.replaceAll(`{${key}}`, value),
    template,
  );
}

function languageAlternates(path: string) {
  const en = absoluteUrl(path);
  const tr = absoluteUrl(path.includes('?') ? `${path}&lang=tr` : `${path}?lang=tr`);
  return {
    canonical: en,
    languages: {
      en,
      tr,
      'x-default': en,
    },
  };
}

export interface BuildPageMetadataInput {
  path: string;
  title: string;
  description: string;
  lang: Lang;
  image?: string;
  noIndex?: boolean;
}

export function buildPageMetadata({
  path,
  title,
  description,
  lang,
  image,
  noIndex,
}: BuildPageMetadataInput): Metadata {
  const url = absoluteUrl(path);
  const ogLocale = lang === 'tr' ? 'tr_TR' : 'en_US';
  const ogLocaleAlternate = lang === 'tr' ? 'en_US' : 'tr_TR';

  const metadata: Metadata = {
    title,
    description,
    ...(!noIndex
      ? {
          alternates: languageAlternates(path),
        }
      : {}),
    openGraph: {
      title,
      description,
      url,
      type: 'website',
      locale: ogLocale,
      alternateLocale: [ogLocaleAlternate],
      siteName: SITE_NAME,
      ...(image ? { images: [{ url: image }] } : {}),
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      ...(image ? { images: [image] } : {}),
    },
  };

  if (noIndex) {
    metadata.robots = { index: false, follow: true };
  }

  return metadata;
}

export function buildPageMetadataFromSeoKey(
  lang: Lang,
  page: SeoPageKey,
  path: string,
  overrides?: Partial<Pick<BuildPageMetadataInput, 'title' | 'description' | 'image' | 'noIndex'>> & {
    absoluteTitle?: boolean;
  },
  seoCopy?: SeoCopy,
): Metadata {
  const copy = seoCopy ?? getSeoCopy(lang, page);
  const title = overrides?.title ?? copy.title;
  const base = buildPageMetadata({
    path,
    title,
    description: overrides?.description ?? copy.description,
    lang,
    image: overrides?.image,
    noIndex: overrides?.noIndex,
  });
  if (overrides?.absoluteTitle || page === 'home') {
    return { ...base, title: { absolute: title } };
  }
  return base;
}

/* ── seoOverride extras: share image, noindex, canonical ───────────────── */

/** Optional, language-independent fields of a seoOverride document (Studio / admin "SEO"). */
export interface SeoOverrideExtras {
  /** Sanity CDN URL of the share image (original size). */
  ogImage: string | null;
  noindex: boolean;
  /** Path ("/production") or absolute URL, already validated. */
  canonical: string | null;
}

export const EMPTY_SEO_EXTRAS: SeoOverrideExtras = { ogImage: null, noindex: false, canonical: null };

const SEO_EXTRAS_QUERY = `*[_type == "seoOverride" && pageKey == $pageKey][0]{
  "ogImage": ogImage.asset->url, noindex, canonical
}`;

export function parseSeoExtras(raw: unknown): SeoOverrideExtras {
  if (!raw || typeof raw !== 'object') return EMPTY_SEO_EXTRAS;
  const r = raw as { ogImage?: unknown; noindex?: unknown; canonical?: unknown };
  return {
    ogImage: typeof r.ogImage === 'string' && r.ogImage.startsWith('https://') ? r.ogImage : null,
    noindex: r.noindex === true,
    canonical: normalizeCanonical(r.canonical),
  };
}

/** Never throws: a failed read keeps today's metadata. */
export async function getSeoOverrideExtras(page: SeoPageKey): Promise<SeoOverrideExtras> {
  try {
    return parseSeoExtras(await sanityFetch<unknown>(SEO_EXTRAS_QUERY, { pageKey: page }));
  } catch (error) {
    console.error(`[SEO] seoOverride extras failed for ${page}:`, error);
    return EMPTY_SEO_EXTRAS;
  }
}

type PageMetadataOverrides = Partial<Pick<BuildPageMetadataInput, 'title' | 'description' | 'image' | 'noIndex'>> & {
  absoluteTitle?: boolean;
};

/**
 * Page metadata from the SEO copy plus the seoOverride extras. Code overrides
 * win (e.g. /home-v1 is always noindex); every extra that is empty leaves the
 * output exactly as before. Note: routes with an opengraph-image file serve
 * that file as og:image — lib/routeOgImage.ts swaps in the share image via
 * `seoOgImageResponse`.
 */
export function buildPageMetadataWithExtras(
  lang: Lang,
  page: SeoPageKey,
  path: string,
  overrides: PageMetadataOverrides | undefined,
  seo: SeoCopy | undefined,
  extras: SeoOverrideExtras,
): Metadata {
  const image = overrides?.image ?? ogImageUrl(extras.ogImage) ?? undefined;
  const noIndex = overrides?.noIndex ?? (extras.noindex ? true : undefined);
  const meta = buildPageMetadataFromSeoKey(
    lang,
    page,
    path,
    { ...overrides, ...(image ? { image } : {}), ...(noIndex ? { noIndex } : {}) },
    seo,
  );
  const canonical = noIndex ? null : resolveCanonical(extras.canonical, getSiteUrl());
  if (canonical && meta.alternates) {
    meta.alternates = { ...meta.alternates, canonical };
  }
  return meta;
}

export async function generatePageMetadata(
  page: SeoPageKey,
  path: string,
  overrides?: PageMetadataOverrides,
): Promise<Metadata> {
  const lang = await getMetadataLang();
  const [seo, extras] = await Promise.all([getPageSeo(page, lang), getSeoOverrideExtras(page)]);
  return buildPageMetadataWithExtras(lang, page, path, overrides, seo, extras);
}

/**
 * For opengraph-image routes: the seoOverride share image as a 1200×630 PNG
 * response, or null (no image set / fetch failed) so the route renders its
 * generated card as today.
 */
export async function seoOgImageResponse(page: SeoPageKey): Promise<Response | null> {
  const { ogImage } = await getSeoOverrideExtras(page);
  const url = ogImageUrl(ogImage);
  // Only ever proxy Sanity's own CDN (asset->url always is); anything else keeps the generated card.
  if (!url || !url.startsWith('https://cdn.sanity.io/images/')) return null;
  try {
    const res = await fetch(url.replace('auto=format', 'fm=png'), { next: { revalidate: 3600 } });
    if (!res.ok || !res.body) return null;
    return new Response(res.body, {
      headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=3600' },
    });
  } catch {
    return null;
  }
}

export async function generatePhotographerMetadata(
  photographer: Photographer | undefined,
  id: string,
): Promise<Metadata> {
  const lang = await getMetadataLang();
  const path = `/${id}`;

  if (!photographer) {
    // Unknown slug renders the global 404 — use the same title so tabs/history read "404".
    const copy = translations[lang].seo.notFound;
    const meta = buildPageMetadata({
      path,
      title: copy.title,
      description: copy.description,
      lang,
      noIndex: true,
    });
    return { ...meta, title: { absolute: copy.title } };
  }

  const copy = translations[lang].seo.photographer;
  const title = formatSeoTemplate(copy.titleTemplate, { name: photographer.fullName });
  const description = formatSeoTemplate(copy.descriptionTemplate, {
    name: photographer.fullName,
    // CMS roles are stored in caps ("PHOTOGRAPHER") — read as words in the snippet.
    title: rolesPhrase(photographer.roles, lang),
  });

  const preview = photographer.preview;
  const image = preview.startsWith('http') ? preview : absoluteUrl(preview);

  return buildPageMetadata({
    path,
    title,
    description,
    lang,
    image,
  });
}

export { SITE_NAME };
