/**
 * Per-work SEO ("seo" object on aiWork and productionProject) for the admin
 * work editors: form shapes, loaders from the raw document value and input
 * whitelisting. Client-safe (no server imports). The public pages read the
 * same fields through lib/sanity.aiPowered.ts / lib/sanity.productionProjects.ts
 * and merge them with lib/seoFields.shared.ts → resolveWorkSeo.
 */

import type { AiWorkForm } from './aiWork.shared';
import { cleanPageValue, type PageField } from './pageFields';
import type { ProductionForm } from './production.shared';
import { sanitizeImage, toSingleImage } from './sanitize';
import type { AdminImage } from './types';

/**
 * Storage caps. The ~70 / ~170 limits are typing limits in the editors and
 * warnings in Studio, not hard limits: Studio can save longer text, and
 * clipping it here on load would silently cut it on the next admin save.
 */
export const WORK_SEO_TITLE_STORE_MAX = 500;
export const WORK_SEO_DESCRIPTION_STORE_MAX = 5000;

export type LocalizedText = { tr?: string; en?: string };

/** aiWork.seo — single-language text, like the rest of the aiWork document. */
export interface AiWorkSeoForm extends Record<string, unknown> {
  title: string;
  description: string;
  ogImage: AdminImage | null;
}

/** productionProject.seo — localized like the project's own title/description. */
export interface ProductionSeoForm extends Record<string, unknown> {
  title: LocalizedText | null;
  description: LocalizedText | null;
  ogImage: AdminImage | null;
}

export type AiWorkEditorForm = AiWorkForm & { seo: AiWorkSeoForm };
export type ProductionEditorForm = ProductionForm & { seo: ProductionSeoForm };

const isObj = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');

function localized(v: unknown, max: number): LocalizedText | null {
  if (!isObj(v)) return null;
  const out: LocalizedText = {};
  for (const l of ['tr', 'en'] as const) {
    const s = text(v[l], max);
    if (s) out[l] = s;
  }
  return Object.keys(out).length ? out : null;
}

export const emptyAiWorkSeoForm = (): AiWorkSeoForm => ({ title: '', description: '', ogImage: null });
export const emptyProductionSeoForm = (): ProductionSeoForm => ({ title: null, description: null, ogImage: null });

/** Raw `seo` value of an aiWork document (draft or published) → editor form. */
export function aiWorkSeoToForm(raw: unknown): AiWorkSeoForm {
  if (!isObj(raw)) return emptyAiWorkSeoForm();
  return {
    title: text(raw.title, WORK_SEO_TITLE_STORE_MAX),
    description: text(raw.description, WORK_SEO_DESCRIPTION_STORE_MAX),
    ogImage: sanitizeImage(raw.ogImage),
  };
}

/** Raw `seo` value of a productionProject document → editor form. */
export function productionSeoToForm(raw: unknown): ProductionSeoForm {
  if (!isObj(raw)) return emptyProductionSeoForm();
  return {
    title: localized(raw.title, WORK_SEO_TITLE_STORE_MAX),
    description: localized(raw.description, WORK_SEO_DESCRIPTION_STORE_MAX),
    ogImage: sanitizeImage(raw.ogImage),
  };
}

const LS_FIELD: PageField = { name: 'title', title: 'Arama başlığı', type: 'localizedString' };
const LT_FIELD: PageField = { name: 'description', title: 'Arama açıklaması', type: 'localizedText' };

/** Clip each language before the generic localized cleaner. */
function clipLocalized(v: unknown, max: number): unknown {
  if (!isObj(v)) return v;
  return { tr: text(v.tr, max), en: text(v.en, max) };
}

/**
 * Whitelist the untrusted `seo` value from the aiWork editor. Returns the
 * object to store, or null (= unset the field) when every member is empty.
 */
export function sanitizeAiWorkSeo(input: unknown): Record<string, unknown> | null {
  const src = isObj(input) ? input : {};
  const out: Record<string, unknown> = {};
  const title = text(src.title, WORK_SEO_TITLE_STORE_MAX).replace(/\s+/g, ' ').trim();
  const description = text(src.description, WORK_SEO_DESCRIPTION_STORE_MAX).trim();
  const ogImage = toSingleImage(sanitizeImage(src.ogImage));
  if (title) out.title = title;
  if (description) out.description = description;
  if (ogImage) out.ogImage = ogImage;
  return Object.keys(out).length ? out : null;
}

/** Same for the productionProject editor (localized title/description). */
export function sanitizeProductionSeo(input: unknown): Record<string, unknown> | null {
  const src = isObj(input) ? input : {};
  const out: Record<string, unknown> = {};
  const title = cleanPageValue(LS_FIELD, clipLocalized(src.title, WORK_SEO_TITLE_STORE_MAX));
  const description = cleanPageValue(LT_FIELD, clipLocalized(src.description, WORK_SEO_DESCRIPTION_STORE_MAX));
  const ogImage = toSingleImage(sanitizeImage(src.ogImage));
  if (title) out.title = title;
  if (description) out.description = description;
  if (ogImage) out.ogImage = ogImage;
  return Object.keys(out).length ? out : null;
}

/** Did the client send a `seo` key at all? (autosave sends changed top-level keys only) */
export const hasSeoKey = (fields: unknown): boolean =>
  isObj(fields) && Object.prototype.hasOwnProperty.call(fields, 'seo');

/** Everything but `seo`, for the existing per-module whitelists. */
export function withoutSeo<T extends Record<string, unknown>>(fields: T | null | undefined): Omit<T, 'seo'> {
  if (!isObj(fields)) return {} as Omit<T, 'seo'>;
  const rest: Record<string, unknown> = { ...fields };
  delete rest.seo;
  return rest as Omit<T, 'seo'>;
}
