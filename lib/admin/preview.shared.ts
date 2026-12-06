/**
 * Draft preview from the panel — pure, client-safe helpers. "Önizle" opens
 * `/admin/api/preview`, which turns on Next draft mode for this browser and
 * redirects to the document's public page (drafts perspective, see
 * lib/sanity.client.ts getSanityFetchClient). Only same-site relative paths
 * are ever redirected to.
 */

import { publicHrefFor } from './routes';

export const PREVIEW_ROUTE = '/admin/api/preview';

/** Types whose public URL depends on the (draft) slug — resolved on the server. */
export const PREVIEW_SLUG_TYPES: ReadonlySet<string> = new Set(['aiWork', 'productionProject', 'photographer']);

/** Path prefixes that are never a preview target. */
const BLOCKED_PREFIXES = ['/admin', '/api', '/studio', '/_next'];
const MAX_PATH = 512;
const PROBE_ORIGIN = 'http://preview.invalid';

/** A type with a public page of its own (publicHrefFor knows it). */
export function isPreviewDocType(type: unknown): type is string {
  return typeof type === 'string' && /^[A-Za-z][A-Za-z0-9]{0,63}$/.test(type) && publicHrefFor(type, null) !== null;
}

/**
 * Same-site relative path ("/ai-powered/works/x?y=1") or null. Rejects
 * absolute and protocol-relative URLs ("//evil", "/\\evil"), backslashes,
 * whitespace/control characters, and the panel/API/Studio/_next areas.
 */
export function safePreviewPath(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_PATH) return null;
  if (!raw.startsWith('/') || raw.startsWith('//')) return null;
  if (/[\\\s\u0000-\u001F\u007F]/.test(raw)) return null;
  let url: URL;
  try {
    url = new URL(raw, PROBE_ORIGIN);
  } catch {
    return null;
  }
  if (url.origin !== PROBE_ORIGIN) return null;
  const path = url.pathname;
  const lower = path.toLowerCase();
  if (BLOCKED_PREFIXES.some((p) => lower === p || lower.startsWith(`${p}/`))) return null;
  return `${path}${url.search}`;
}

/**
 * Href for the editor's "Önizle": slug types (and types with a page) go by
 * id + type so the server reads the current draft slug; other editors pass
 * their own `previewHref` through the path guard.
 */
export function previewRouteHref(opts: {
  docRef?: { id: string; type: string } | null;
  previewHref?: string | null;
}): string | null {
  const { docRef, previewHref } = opts;
  const byId = (ref: { id: string; type: string }) =>
    `${PREVIEW_ROUTE}?id=${encodeURIComponent(ref.id.replace(/^drafts\./, ''))}&type=${encodeURIComponent(ref.type)}`;
  if (docRef && PREVIEW_SLUG_TYPES.has(docRef.type)) return byId(docRef);
  if (previewHref) {
    const path = safePreviewPath(previewHref);
    return path ? `${PREVIEW_ROUTE}?path=${encodeURIComponent(path)}` : null;
  }
  if (docRef && isPreviewDocType(docRef.type)) return byId(docRef);
  return null;
}

/**
 * Public path for a document from its published/draft rows (draft slug wins).
 * Null when a row has another type. No rows → the type's index page.
 */
export function resolvePreviewPath(
  rows: { _id: string; _type: string; slug?: string | null }[],
  publishedId: string,
  type: string,
): string | null {
  const draft = rows.find((r) => r._id === `drafts.${publishedId}`);
  const published = rows.find((r) => r._id === publishedId);
  if ((draft && draft._type !== type) || (published && published._type !== type)) return null;
  const path = publicHrefFor(type, draft?.slug ?? published?.slug ?? null);
  return path ? safePreviewPath(path) : null;
}
