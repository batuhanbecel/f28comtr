import type { PageField } from '@/lib/admin/pageFields';
import type { AdminImage } from '@/lib/admin/types';
import { normalizeCanonical, SEO_DESCRIPTION_MAX as DESCRIPTION_MAX, SEO_TITLE_MAX as TITLE_MAX } from '@/lib/seoFields.shared';

/** Mirrors PAGE_KEYS in sanity/schemas/seoOverride.ts. */
export const SEO_PAGE_KEYS = [
  { value: 'home', label: 'Anasayfa' },
  { value: 'production', label: 'Production' },
  { value: 'aiPowered', label: 'AI Powered' },
  { value: 'aiPoweredPortfolio', label: 'AI Powered Portfolyo' },
  { value: 'portfolios', label: 'Portfolyolar' },
  { value: 'about', label: 'Hakkımızda' },
  { value: 'contact', label: 'İletişim' },
  { value: 'photographer', label: 'Fotoğrafçı (şablon)' },
  { value: 'notFound', label: '404 / Sayfa bulunamadı' },
] as const;

export type SeoPageKey = (typeof SEO_PAGE_KEYS)[number]['value'];

export const seoPageLabel = (key: string | undefined) => SEO_PAGE_KEYS.find((p) => p.value === key)?.label ?? key ?? '';
export const isSeoPageKey = (v: unknown): v is SeoPageKey => SEO_PAGE_KEYS.some((p) => p.value === v);

export const SEO_TITLE_MAX = TITLE_MAX;
export const SEO_DESCRIPTION_MAX = DESCRIPTION_MAX;

/**
 * Page keys whose metadata goes through generatePageMetadata (lib/seo.ts), the
 * only place the share image / noindex / canonical extras are applied. The
 * photographer and 404 entries are templates for many URLs.
 */
export const SEO_EXTRAS_KEYS: readonly string[] = [
  'home',
  'production',
  'aiPowered',
  'aiPoweredPortfolio',
  'portfolios',
  'about',
  'contact',
];

/** Public path per page key, for the search result preview. */
export const SEO_PAGE_PATHS: Record<string, string> = {
  home: '/',
  production: '/production',
  aiPowered: '/ai-powered',
  aiPoweredPortfolio: '/ai-powered/portfolio',
  portfolios: '/portfolios',
  about: '/about',
  contact: '/contact',
  // Artist pages live at the root (/[id]); this is a sample slug for the template preview.
  photographer: '/sanatci-adi',
  notFound: '/404',
};

/** Turkish problem text for an invalid canonical override; undefined when empty or valid. */
export function canonicalError(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.trim() === '') return undefined;
  return normalizeCanonical(value) ? undefined : 'Kanonik adres "/" ile başlayan bir yol ya da https:// ile başlayan bir adres olmalı.';
}

export interface SeoLang {
  title?: string;
  description?: string;
}
export interface SeoForm extends Record<string, unknown> {
  pageKey: string;
  en: SeoLang | null;
  tr: SeoLang | null;
  /** Optional extras (lib/seo.ts → buildPageMetadataWithExtras); empty = today's behaviour. */
  ogImage: AdminImage | null;
  noindex: boolean;
  canonical: string;
}

const lang = (name: 'en' | 'tr', title: string): PageField => ({
  name,
  title,
  type: 'object',
  fields: [
    { name: 'title', title: 'Başlık', type: 'string' },
    { name: 'description', title: 'Açıklama', type: 'text' },
  ],
});

/** Sanitiser config for the text fields (pageKey is validated separately). */
export const SEO_TEXT_FIELDS: PageField[] = [lang('en', 'İngilizce'), lang('tr', 'Türkçe')];

export interface SeoListItem {
  _id: string;
  pageKey: string;
  enTitle: string;
  trTitle: string;
  status: 'published' | 'draft' | 'changed';
  updatedAt: string;
}
