import 'server-only';

import { orderRankBefore } from '@/sanity/lib/lexorank';
import { slugifyTr } from '@/sanity/lib/slugify';

import { aiWorkToForm, type AiWorkDocRaw, type AiWorkForm, type AiWorkListItem } from './aiWork.shared';
import { adminClient } from './client';
import { getDocWithDraft, isSlugAvailable, toPublishedId } from './docs';
import { randomKey } from './image';
import { sanitizeImages } from './sanitize';
import { docStatus, type DocStatus } from './types';

export const AI_WORK_TYPE = 'aiWork';

interface ListRow {
  _id: string;
  _updatedAt: string;
  brand?: string;
  title?: string;
  slug?: string;
  category?: string;
  year?: number;
  orderRank?: string;
  cover?: string;
  imageCount?: number;
}

/** Every work, draft values over published, in site order (orderRank asc). */
export async function listAiWorks(): Promise<AiWorkListItem[]> {
  const rows = await adminClient().fetch<ListRow[]>(
    `*[_type == "aiWork"]{
      _id, _updatedAt, brand, title, "slug": slug.current, category, year, orderRank,
      "cover": coalesce(images[0].asset->url, image.asset->url),
      "imageCount": count(images)
    }`,
  );
  const byId = new Map<string, { draft?: ListRow; published?: ListRow }>();
  for (const row of rows) {
    const id = toPublishedId(row._id);
    const entry = byId.get(id) ?? {};
    if (row._id.startsWith('drafts.')) entry.draft = row;
    else entry.published = row;
    byId.set(id, entry);
  }
  const items: AiWorkListItem[] = [];
  for (const [id, { draft, published }] of byId) {
    const row = (draft ?? published)!;
    items.push({
      _id: id,
      brand: row.brand ?? '',
      title: row.title ?? '',
      slug: row.slug ?? '',
      category: row.category ?? '',
      year: row.year ?? null,
      cover: row.cover ?? null,
      imageCount: row.imageCount ?? 0,
      // Order is written to both versions; published wins when they differ.
      orderRank: published?.orderRank ?? draft?.orderRank ?? '',
      status: docStatus(Boolean(draft), Boolean(published)),
      updatedAt: row._updatedAt,
    });
  }
  return items.sort((a, b) => (a.orderRank || '~').localeCompare(b.orderRank || '~'));
}

export interface AiWorkEditorData {
  id: string;
  form: AiWorkForm;
  /** Hidden legacy filter key (derived from brand on the site; shown read-only). */
  brandKey: string | null;
  status: DocStatus;
  isPublished: boolean;
  exists: boolean;
  updatedAt: string | null;
}

export async function getAiWork(id: string): Promise<AiWorkEditorData | null> {
  const { doc, hasDraft, isPublished } = await getDocWithDraft<AiWorkDocRaw>(id);
  if (!doc || doc._type !== AI_WORK_TYPE) return null;
  return {
    id,
    form: aiWorkToForm(doc),
    brandKey: doc.brandKey ?? null,
    status: docStatus(hasDraft, isPublished),
    isPublished,
    exists: true,
    updatedAt: doc._updatedAt ?? null,
  };
}

export const ORDER_RANK_RE = /^[0-9a-z|:]{1,64}$/i;

/** Does the work exist at all (draft or published)? */
export async function aiWorkExists(id: string): Promise<boolean> {
  const n = await adminClient().fetch<number>(`count(*[_id in [$id, $draftId]])`, { id, draftId: `drafts.${id}` });
  return n > 0;
}

/** Rank for a new work: top of the list. */
export async function newAiWorkRank(): Promise<string> {
  const first = await adminClient().fetch<string | null>(
    `*[_type == "aiWork" && defined(orderRank)] | order(orderRank asc)[0].orderRank`,
  );
  return orderRankBefore(first ?? null);
}

/* ── Input sanitising (server actions receive untrusted JSON) ──────────── */

const str = (v: unknown, max = 2000) => (typeof v === 'string' ? v.slice(0, max) : undefined);
const strList = (v: unknown, max = 60) =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '').slice(0, max).map((x) => x.trim().slice(0, 120)) : undefined;
const ID_LIST_RE = /^[A-Za-z0-9._-]{1,128}$/;
const refList = (v: unknown) =>
  Array.isArray(v)
    ? v
        .filter((x): x is string => typeof x === 'string' && ID_LIST_RE.test(x) && !x.startsWith('drafts.'))
        .slice(0, 40)
        .map((ref) => ({ _type: 'reference' as const, _ref: ref, _key: randomKey() }))
    : undefined;
/** Whitelist + coerce editor fields into aiWork document values. */
export function sanitizeAiWorkFields(input: unknown): Record<string, unknown> {
  const src = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  const has = (k: string) => Object.prototype.hasOwnProperty.call(src, k);

  for (const key of ['brand', 'title', 'agency', 'imageAlt'] as const) {
    if (has(key)) out[key] = str(src[key], key === 'imageAlt' ? 300 : 200)?.trim() || null;
  }
  if (has('description')) out.description = str(src.description, 5000) || null;
  if (has('instagramUrl')) {
    const url = str(src.instagramUrl, 500)?.trim();
    out.instagramUrl = url && /^https?:\/\//i.test(url) ? url : null;
  }
  if (has('slug')) {
    const slug = slugifyTr(str(src.slug, 120) ?? '').slice(0, 80);
    out.slug = slug ? { _type: 'slug', current: slug } : null;
  }
  if (has('category')) out.category = src.category === 'hybrid' ? 'hybrid' : 'fullAi';
  if (has('year')) {
    const y = typeof src.year === 'number' ? Math.round(src.year) : NaN;
    out.year = y >= 2000 && y <= 2100 ? y : null;
  }
  if (has('tags')) out.tags = strList(src.tags) ?? null;
  if (has('images')) out.images = sanitizeImages(src.images) ?? null;
  // Legacy single image: may be kept or cleared (after moving it into images).
  if (has('image')) out.image = src.image ? (sanitizeImages([src.image])?.[0] ?? null) : null;
  if (has('credits')) {
    const c = (src.credits && typeof src.credits === 'object' ? src.credits : {}) as Record<string, unknown>;
    out.credits = {
      photographers: (refList(c.photographers) ?? []).slice(0, 1),
      aiArtistProfiles: refList(c.aiArtistProfiles) ?? [],
      aiArtists: strList(c.aiArtists) ?? [],
      retouchers: refList(c.retouchers) ?? [],
    };
  }
  // Empty arrays → unset so the document stays tidy.
  for (const [k, v] of Object.entries(out)) if (Array.isArray(v) && v.length === 0) out[k] = null;
  return out;
}

/** Problems that block publishing (Turkish, shown to the editor). */
export async function aiWorkPublishProblems(id: string): Promise<string[]> {
  const { doc } = await getDocWithDraft<AiWorkDocRaw>(id);
  if (!doc) return ['Belge bulunamadı.'];
  const problems: string[] = [];
  if (!doc.brand?.trim()) problems.push('Marka zorunlu.');
  if (!doc.images?.length && !doc.image?.asset?._ref) problems.push('En az bir görsel ekleyin.');
  const slug = doc.slug?.current;
  if (!slug) problems.push('Slug zorunlu.');
  else if (!(await isSlugAvailable(AI_WORK_TYPE, slug, id))) problems.push('Bu slug başka bir çalışmada kullanılıyor.');
  return problems;
}
