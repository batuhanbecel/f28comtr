/**
 * Client-safe SEO helpers shared by the public metadata (lib/seo.ts, the work
 * detail pages) and the /admin editors (SerpPreview, sanitizers). No server
 * imports here.
 */

/** Google truncates around these lengths (characters, roughly 580px / 920px). */
export const SERP_TITLE_IDEAL = 60;
export const SERP_DESCRIPTION_IDEAL = 160;
/** Hard caps for stored values (same as the Studio warnings). */
export const SEO_TITLE_MAX = 70;
export const SEO_DESCRIPTION_MAX = 170;

/** Root layout title template (app/layout.tsx) — appended to every page title except the home page. */
export const SITE_TITLE_SUFFIX = ' | f/2.8 Production Agency';

export type SerpLengthStatus = 'empty' | 'short' | 'ok' | 'long';

/** Under ~60% of the ideal reads as thin; above the ideal Google cuts it. */
export function serpLengthStatus(length: number, ideal: number): SerpLengthStatus {
  if (length <= 0) return 'empty';
  if (length > ideal) return 'long';
  if (length < Math.round(ideal * 0.6)) return 'short';
  return 'ok';
}

/**
 * Canonical override: a site path ("/production") or an absolute http(s) URL.
 * Returns the cleaned value or null when empty/invalid (protocol-relative
 * "//host" and spaces are rejected).
 */
export function normalizeCanonical(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const v = raw.trim().slice(0, 500);
  if (!v) return null;
  if (/^\/(?!\/)\S*$/.test(v)) return v;
  if (/^https?:\/\/[^\s/]+\S*$/i.test(v)) return v;
  return null;
}

/** Absolute canonical URL for a stored override, given the site base URL. */
export function resolveCanonical(raw: unknown, siteUrl: string): string | null {
  const v = normalizeCanonical(raw);
  if (!v) return null;
  if (v.startsWith('/')) return v === '/' ? siteUrl : `${siteUrl}${v}`;
  return v;
}

/**
 * Social share size for a Sanity CDN image URL (1200×630 crop, honours the
 * hotspot). Other URLs are returned unchanged.
 */
export function ogImageUrl(src: string | null | undefined): string | null {
  if (typeof src !== 'string' || !src) return null;
  if (!src.startsWith('https://cdn.sanity.io/images/')) return src;
  const base = src.split('?')[0];
  return `${base}?w=1200&h=630&fit=crop&auto=format&q=85`;
}

/** "f28.com.tr › ai-powered › works › slug" — Google's breadcrumb-style URL line. */
export function serpUrlLine(url: string): string {
  try {
    const u = new URL(url);
    const host = u.host.replace(/^www\./, '');
    const parts = u.pathname.split('/').filter(Boolean).map((p) => decodeURIComponent(p));
    return [host, ...parts].join(' › ');
  } catch {
    return url;
  }
}

/** Cut at a word boundary near `max` characters and add an ellipsis, like the results page. */
export function truncateSerp(text: string, max: number): string {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s.,;:—-]+$/, '')} …`;
}

/* ── Per-work SEO (aiWork.seo / productionProject.seo) ─────────────────── */

/** The optional "seo" object of a work as the public pages read it (text already in the visitor's language). */
export interface WorkSeoValues {
  title?: string | null;
  description?: string | null;
  /** Sanity CDN URL of the share image (original). */
  ogImage?: string | null;
}

export interface ResolvedWorkSeo {
  title: string;
  description: string;
  /** Share image URL, or undefined when the work has no image at all. */
  image?: string;
}

const filled = (v: unknown): string | undefined =>
  typeof v === 'string' && v.trim() !== '' ? v.replace(/\s+/g, ' ').trim() : undefined;

/**
 * Field-by-field merge of a work's SEO overrides over today's metadata:
 * an empty field keeps the fallback, so a work without SEO values renders
 * exactly the metadata it had before the fields existed.
 */
export function resolveWorkSeo(
  seo: WorkSeoValues | null | undefined,
  fallback: { title: string; description: string; image?: string | null },
): ResolvedWorkSeo {
  const title = filled(seo?.title) ?? fallback.title;
  const description = filled(seo?.description) ?? fallback.description;
  const custom = typeof seo?.ogImage === 'string' && seo.ogImage.startsWith('https://') ? ogImageUrl(seo.ogImage) : null;
  const image = custom ?? (fallback.image || undefined);
  return { title, description, ...(image ? { image } : {}) };
}

/** A `{ en, tr }` value in one language, without falling back to the other one. */
export function pickLocalized(value: unknown, lang: 'en' | 'tr'): string | undefined {
  if (!value || typeof value !== 'object') return undefined;
  return filled((value as Record<string, unknown>)[lang]);
}
