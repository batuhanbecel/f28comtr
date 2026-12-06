import 'server-only';

import { adminClient } from '@/lib/admin/client';
import { getDocWithDraft, toPublishedId } from '@/lib/admin/docs';
import { cleanPageValue } from '@/lib/admin/pageFields';
import { sanitizeImage, toSingleImage } from '@/lib/admin/sanitize';
import { docStatus, type DocStatus } from '@/lib/admin/types';

import { canonicalError, isSeoPageKey, SEO_TEXT_FIELDS, type SeoForm, type SeoListItem } from './shared';

export const SEO_TYPE = 'seoOverride';

interface Raw {
  pageKey?: string;
  en?: { title?: string; description?: string };
  tr?: { title?: string; description?: string };
  ogImage?: unknown;
  noindex?: boolean;
  canonical?: string;
}

interface ListRow {
  _id: string;
  _updatedAt: string;
  pageKey?: string;
  enTitle?: string;
  trTitle?: string;
}

export async function listSeo(): Promise<SeoListItem[]> {
  const rows = await adminClient().fetch<ListRow[]>(
    `*[_type == "seoOverride"]{_id, _updatedAt, pageKey, "enTitle": en.title, "trTitle": tr.title}`,
  );
  const byId = new Map<string, { draft?: ListRow; published?: ListRow }>();
  for (const row of rows) {
    const id = toPublishedId(row._id);
    const entry = byId.get(id) ?? {};
    if (row._id.startsWith('drafts.')) entry.draft = row;
    else entry.published = row;
    byId.set(id, entry);
  }
  const items: SeoListItem[] = [];
  for (const [id, { draft, published }] of byId) {
    const row = (draft ?? published)!;
    items.push({
      _id: id,
      pageKey: row.pageKey ?? '',
      enTitle: row.enTitle ?? '',
      trTitle: row.trTitle ?? '',
      status: docStatus(Boolean(draft), Boolean(published)),
      updatedAt: row._updatedAt,
    });
  }
  return items.sort((a, b) => a.pageKey.localeCompare(b.pageKey));
}

export const emptySeoForm = (pageKey = ''): SeoForm => ({
  pageKey,
  en: null,
  tr: null,
  ogImage: null,
  noindex: false,
  canonical: '',
});

export async function getSeo(id: string): Promise<{ form: SeoForm; status: DocStatus } | null> {
  const { doc, hasDraft, isPublished } = await getDocWithDraft<Raw>(id);
  if (!doc || doc._type !== SEO_TYPE) return null;
  return {
    form: {
      pageKey: doc.pageKey ?? '',
      en: doc.en ?? null,
      tr: doc.tr ?? null,
      ogImage: sanitizeImage(doc.ogImage),
      noindex: doc.noindex === true,
      canonical: typeof doc.canonical === 'string' ? doc.canonical.slice(0, 500) : '',
    },
    status: docStatus(hasDraft, isPublished),
  };
}

/** pageKeys used by other seoOverride documents (draft or published). */
export async function takenPageKeys(exceptId: string): Promise<string[]> {
  const pid = toPublishedId(exceptId);
  const keys = await adminClient().fetch<string[]>(
    `array::unique(*[_type == "seoOverride" && defined(pageKey) && !(_id in [$id, $draftId])].pageKey)`,
    { id: pid, draftId: `drafts.${pid}` },
  );
  return keys;
}

/** Whitelist + clean SEO editor fields (server actions receive untrusted JSON). */
export function sanitizeSeoFields(input: unknown): Record<string, unknown> {
  const src = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  if ('pageKey' in src) out.pageKey = isSeoPageKey(src.pageKey) ? src.pageKey : null;
  for (const f of SEO_TEXT_FIELDS) {
    if (f.name in src) out[f.name] = cleanPageValue(f, src[f.name]) ?? null;
  }
  // Extras: unset when empty/false so a document without them behaves exactly as before.
  if ('ogImage' in src) out.ogImage = toSingleImage(sanitizeImage(src.ogImage));
  if ('noindex' in src) out.noindex = src.noindex === true ? true : null;
  // Stored as typed (autosave runs mid-typing); publishing refuses an invalid value
  // and the public metadata ignores one (normalizeCanonical).
  if ('canonical' in src) out.canonical = typeof src.canonical === 'string' ? src.canonical.trim().slice(0, 500) || null : null;
  return out;
}

export async function seoPublishProblems(id: string): Promise<string[]> {
  const { doc } = await getDocWithDraft<Raw>(id);
  if (!doc) return ['Belge bulunamadı.'];
  const problems: string[] = [];
  if (!isSeoPageKey(doc.pageKey)) problems.push('Sayfa seçin.');
  else if ((await takenPageKeys(id)).includes(doc.pageKey)) problems.push('Bu sayfa için zaten bir SEO düzenlemesi var.');
  const canonicalProblem = canonicalError(doc.canonical);
  if (canonicalProblem) problems.push(canonicalProblem);
  return problems;
}
