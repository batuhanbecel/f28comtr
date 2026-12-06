/**
 * "Çoğalt" (duplicate) — pure, client-safe helpers. The copy is a new draft
 * `drafts.<uuid>` with the source's content (draft over published), the
 * title suffixed " (kopya)" and a free slug. System fields and orderRank are
 * never copied (the server gives the copy its own rank right after the source).
 */

export const DUPLICATE_TYPES = ['aiWork', 'photographer', 'productionProject', 'seoOverride'] as const;
export type DuplicateType = (typeof DUPLICATE_TYPES)[number];

export const isDuplicateType = (v: unknown): v is DuplicateType =>
  typeof v === 'string' && (DUPLICATE_TYPES as readonly string[]).includes(v);

/** Types with a public slug (must stay unique per type). */
export const DUPLICATE_SLUG_TYPES: ReadonlySet<string> = new Set(['aiWork', 'photographer', 'productionProject']);
/** Types sorted by orderRank (lexorank). */
export const DUPLICATE_RANKED_TYPES: ReadonlySet<string> = new Set(['aiWork', 'photographer', 'productionProject']);

export const COPY_SUFFIX = ' (kopya)';
export const DUPLICATE_SLUG_MAX = 80;
/** Slug length limits of the schemas (photographer slugs are capped at 64). */
const SLUG_MAX_BY_TYPE: Readonly<Record<string, number>> = { photographer: 64 };

/** Longest slug a copy of `type` may get (schema `options.maxLength`). */
export function slugMaxFor(type: string): number {
  return SLUG_MAX_BY_TYPE[type] ?? DUPLICATE_SLUG_MAX;
}
const SLUG_TAIL = '-kopya';
const MAX_CANDIDATES = 20;

/** "Nike" → "Nike (kopya)"; clipped so the result stays within `max`. */
export function withCopySuffix(value: unknown, max = 200): string {
  const base = typeof value === 'string' ? value.trim() : '';
  if (!base) return 'İsimsiz (kopya)';
  return `${base.slice(0, Math.max(1, max - COPY_SUFFIX.length)).trimEnd()}${COPY_SUFFIX}`;
}

/**
 * Field that carries the visible title: aiWork/productionProject → `title`
 * when set, else `brand`; photographer → `fullName`; seoOverride → none (its
 * titles are the live SEO text, so they are copied unchanged).
 */
export function titleFieldFor(type: string, doc: Record<string, unknown>): string | null {
  const filled = (k: string) => typeof doc[k] === 'string' && (doc[k] as string).trim() !== '';
  switch (type) {
    case 'aiWork':
    case 'productionProject':
      if (filled('title')) return 'title';
      return 'brand';
    case 'photographer':
      return 'fullName';
    default:
      return null;
  }
}

/**
 * Slugs to try in order: "nike-air-kopya", "nike-air-kopya-2" … "-kopya-20".
 * An existing "-kopya[-n]" tail is dropped first so copies of copies stay short.
 */
export function copySlugCandidates(base: string, count = MAX_CANDIDATES, max = DUPLICATE_SLUG_MAX): string[] {
  const clean = (base || '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  const root =
    clean
      .replace(/-kopya(?:-\d+)?$/, '')
      .slice(0, max - `${SLUG_TAIL}-${count}`.length)
      .replace(/-+$/, '') || 'is';
  const out: string[] = [];
  for (let i = 1; i <= count; i++) out.push(i === 1 ? `${root}${SLUG_TAIL}` : `${root}${SLUG_TAIL}-${i}`);
  return out;
}

/** First candidate not in `taken`, or null. */
export function pickFreeSlug(candidates: string[], taken: Iterable<string>): string | null {
  const used = new Set(taken);
  return candidates.find((c) => !used.has(c)) ?? null;
}

export interface DuplicateOptions {
  /** New slug (slug types); null/undefined drops the slug. */
  slug?: string | null;
  /** New orderRank (ranked types); null/undefined leaves it out. */
  orderRank?: string | null;
}

/**
 * The new draft document. Top-level system keys (`_id`, `_rev`, `_createdAt`,
 * `_updatedAt`, any other `_…`) and `orderRank` are dropped; nested values
 * (images, references, localized text) are copied as they are. seoOverride
 * loses its `pageKey` — one override per page, the editor picks the page.
 */
export function buildDuplicate(
  source: Record<string, unknown>,
  type: DuplicateType,
  newId: string,
  opts: DuplicateOptions = {},
): Record<string, unknown> & { _id: string; _type: string } {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(source)) {
    if (key.startsWith('_') || key === 'orderRank' || value === undefined) continue;
    out[key] = structuredClone(value);
  }
  const titleKey = titleFieldFor(type, source);
  if (titleKey) out[titleKey] = withCopySuffix(source[titleKey]);
  if (DUPLICATE_SLUG_TYPES.has(type)) {
    if (opts.slug) out.slug = { _type: 'slug', current: opts.slug };
    else delete out.slug;
  }
  if (DUPLICATE_RANKED_TYPES.has(type) && opts.orderRank) out.orderRank = opts.orderRank;
  if (type === 'seoOverride') delete out.pageKey;
  return { _id: `drafts.${newId}`, _type: type, ...out };
}

/** Current slug string of a document (`slug.current`), if any. */
export function slugOf(doc: Record<string, unknown>): string | null {
  const s = doc.slug as { current?: unknown } | string | undefined;
  const v = typeof s === 'string' ? s : s && typeof s.current === 'string' ? s.current : null;
  return v && v.trim() ? v.trim() : null;
}
