import { createOgImage } from '@/lib/createOgImage';
import { getMetadataLang, seoOgImageResponse, type SeoPageKey } from '@/lib/seo';
import { getPageSeo } from '@/lib/cms';
import type { Lang } from '@/lib/translations';

const OG_FOOTER: Record<Lang, string> = {
  en: 'Istanbul, Turkey — Since 2008',
  tr: 'İstanbul — 2008’den beri',
};

const OG_SUBTITLE: Partial<Record<SeoPageKey, Record<Lang, string>>> = {
  home: {
    en: 'Photography · Retouching · AI-Powered',
    tr: 'Fotoğraf · Retouch · AI-Powered',
  },
  production: {
    en: 'Photography · Retouching · Commercial',
    tr: 'Fotoğraf · Retouch · Ticari',
  },
};

function ogHeadline(metaTitle: string): string {
  const short = metaTitle.split('|')[0]?.trim() ?? metaTitle;
  if (short.length <= 36) return short;
  return `${short.slice(0, 33)}…`;
}

export async function renderRouteOgImage(
  page: SeoPageKey,
  options?: { subtitle?: string },
) {
  // Read the request first (cookies): it keeps every opengraph-image route dynamic, so adding or
  // removing a share image takes effect at once instead of being frozen into a build-time prerender.
  const lang = await getMetadataLang();

  // Admin/Studio SEO share image (seoOverride.ogImage) replaces the generated card; null keeps today's card.
  const custom = await seoOgImageResponse(page);
  if (custom) return custom;

  const seo = await getPageSeo(page, lang);
  const subtitle = options?.subtitle ?? OG_SUBTITLE[page]?.[lang];

  return createOgImage({
    alt: seo.title,
    title: ogHeadline(seo.title),
    subtitle,
    footer: OG_FOOTER[lang],
  });
}
