import 'server-only';

import { ROLES_GROQ, normalizeRoles, ARTIST_ROLES } from '@/lib/artistRoles';
import { orderRankAfter } from '@/sanity/lib/lexorank';
import { slugifyTr } from '@/sanity/lib/slugify';

import { artistToForm, RESERVED_ARTIST_SLUGS, type ArtistDocRaw, type ArtistForm, type ArtistListItem } from './artist.shared';
import { adminClient } from './client';
import { getDocWithDraft, isSlugAvailable, toPublishedId } from './docs';
import { sanitizeImage, sanitizeImages, str, toSingleImage } from './sanitize';
import { docStatus, type DocStatus } from './types';

export const ARTIST_TYPE = 'photographer';

interface ListRow {
  _id: string;
  _updatedAt: string;
  fullName?: string;
  slug?: string;
  roles?: unknown;
  thumb?: string;
  imageCount?: number;
  orderRank?: string;
}

/** Every artist (draft values over published) in site order. */
export async function listArtists(): Promise<ArtistListItem[]> {
  const rows = await adminClient().fetch<ListRow[]>(
    `*[_type == "photographer"]{
      _id, _updatedAt, fullName, "slug": slug.current, "roles": ${ROLES_GROQ}, orderRank,
      "thumb": preview.asset->url, "imageCount": count(portfolioImages)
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
  const items: ArtistListItem[] = [];
  for (const [id, { draft, published }] of byId) {
    const row = (draft ?? published)!;
    items.push({
      _id: id,
      fullName: row.fullName ?? '',
      slug: row.slug ?? '',
      roles: normalizeRoles(row.roles),
      thumb: row.thumb ?? null,
      imageCount: row.imageCount ?? 0,
      orderRank: published?.orderRank ?? draft?.orderRank ?? '',
      status: docStatus(Boolean(draft), Boolean(published)),
      updatedAt: row._updatedAt,
    });
  }
  return items.sort((a, b) => (a.orderRank || '~').localeCompare(b.orderRank || '~'));
}

export interface ArtistEditorData {
  id: string;
  form: ArtistForm;
  status: DocStatus;
  exists: boolean;
}

export async function getArtist(id: string): Promise<ArtistEditorData | null> {
  const { doc, hasDraft, isPublished } = await getDocWithDraft<ArtistDocRaw>(id);
  if (!doc || doc._type !== ARTIST_TYPE) return null;
  return { id, form: artistToForm(doc), status: docStatus(hasDraft, isPublished), exists: true };
}

export async function artistExists(id: string): Promise<boolean> {
  const n = await adminClient().fetch<number>(`count(*[_id in [$id, $draftId]])`, { id, draftId: `drafts.${id}` });
  return n > 0;
}

/** New artists go to the end of the list. */
export async function newArtistRank(): Promise<string> {
  const last = await adminClient().fetch<string | null>(
    `*[_type == "photographer" && defined(orderRank)] | order(orderRank desc)[0].orderRank`,
  );
  return orderRankAfter(last ?? null);
}

/** Whitelist + coerce editor fields into photographer values. */
export function sanitizeArtistFields(input: unknown): Record<string, unknown> {
  const src = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  const has = (k: string) => Object.prototype.hasOwnProperty.call(src, k);

  for (const key of ['fullName', 'name'] as const) {
    if (has(key)) out[key] = str(src[key], 120)?.trim() || null;
  }
  if (has('slug')) {
    const slug = slugifyTr(str(src.slug, 120) ?? '').slice(0, 64);
    out.slug = slug ? { _type: 'slug', current: slug } : null;
  }
  if (has('roles')) {
    const raw = Array.isArray(src.roles) ? src.roles : [];
    const roles = ARTIST_ROLES.filter((r) => raw.includes(r));
    out.roles = roles.length ? roles : null;
  }
  if (has('preview')) out.preview = toSingleImage(sanitizeImage(src.preview));
  if (has('portfolioImages')) {
    // Portfolio images carry no alt field in the schema.
    const imgs = sanitizeImages(src.portfolioImages, 500) ?? [];
    out.portfolioImages = imgs.map((i) => {
      const { alt, ...rest } = i;
      void alt;
      return rest;
    });
  }
  for (const [k, v] of Object.entries(out)) if (Array.isArray(v) && v.length === 0) out[k] = null;
  return out;
}

export async function artistPublishProblems(id: string): Promise<string[]> {
  const { doc } = await getDocWithDraft<ArtistDocRaw>(id);
  if (!doc) return ['Belge bulunamadı.'];
  const problems: string[] = [];
  if (!doc.fullName?.trim()) problems.push('Tam isim zorunlu.');
  if (!doc.name?.trim()) problems.push('Kısa ad zorunlu.');
  if (!(Array.isArray(doc.roles) ? doc.roles.length : normalizeRoles(doc.title).length)) problems.push('En az bir görev seçin.');
  if (!doc.preview?.asset?._ref) problems.push('Kapak görseli zorunlu.');
  const slug = doc.slug?.current;
  if (!slug) problems.push('Slug zorunlu.');
  else if (RESERVED_ARTIST_SLUGS.includes(slug)) problems.push('Bu slug sitenin bir sayfasına ait, başka bir slug seçin.');
  else if (!(await isSlugAvailable(ARTIST_TYPE, slug, id))) problems.push('Bu slug başka bir sanatçıda kullanılıyor.');
  return problems;
}
