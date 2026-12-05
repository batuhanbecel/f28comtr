import type { PageField } from '@/lib/admin/pageFields';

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

export const SEO_TITLE_MAX = 70;
export const SEO_DESCRIPTION_MAX = 170;

export interface SeoLang {
  title?: string;
  description?: string;
}
export interface SeoForm extends Record<string, unknown> {
  pageKey: string;
  en: SeoLang | null;
  tr: SeoLang | null;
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
