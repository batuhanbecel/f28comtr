import 'server-only';

import { orderRankBefore } from '@/sanity/lib/lexorank';
import { slugifyTr } from '@/sanity/lib/slugify';

import { adminClient } from './client';
import { getDocWithDraft, isSlugAvailable, toPublishedId } from './docs';
import { productionToForm, type ProductionDocRaw, type ProductionForm, type ProductionListItem } from './production.shared';
import { refList, sanitizeImages, str } from './sanitize';
import { docStatus, type DocStatus } from './types';

export const PRODUCTION_TYPE = 'productionProject';

interface ListRow {
  _id: string;
  _updatedAt: string;
  brand?: string;
  title?: string;
  slug?: string;
  year?: number;
  orderRank?: string;
  cover?: string;
  imageCount?: number;
}

export async function listProductionProjects(): Promise<ProductionListItem[]> {
  const rows = await adminClient().fetch<ListRow[]>(
    `*[_type == "productionProject"]{
      _id, _updatedAt, brand, title, "slug": slug.current, year, orderRank,
      "cover": images[0].asset->url, "imageCount": count(images)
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
  const items: ProductionListItem[] = [];
  for (const [id, { draft, published }] of byId) {
    const row = (draft ?? published)!;
    items.push({
      _id: id,
      brand: row.brand ?? '',
      title: row.title ?? '',
      slug: row.slug ?? '',
      year: row.year ?? null,
      cover: row.cover ?? null,
      imageCount: row.imageCount ?? 0,
      orderRank: published?.orderRank ?? draft?.orderRank ?? '',
      status: docStatus(Boolean(draft), Boolean(published)),
      updatedAt: row._updatedAt,
    });
  }
  return items.sort((a, b) => (a.orderRank || '~').localeCompare(b.orderRank || '~'));
}

export interface ProductionEditorData {
  id: string;
  form: ProductionForm;
  status: DocStatus;
}

export async function getProductionProject(id: string): Promise<ProductionEditorData | null> {
  const { doc, hasDraft, isPublished } = await getDocWithDraft<ProductionDocRaw>(id);
  if (!doc || doc._type !== PRODUCTION_TYPE) return null;
  return { id, form: productionToForm(doc), status: docStatus(hasDraft, isPublished) };
}

export async function productionExists(id: string): Promise<boolean> {
  const n = await adminClient().fetch<number>(`count(*[_id in [$id, $draftId]])`, { id, draftId: `drafts.${id}` });
  return n > 0;
}

/** New projects go to the top of the list. */
export async function newProductionRank(): Promise<string> {
  const first = await adminClient().fetch<string | null>(
    `*[_type == "productionProject" && defined(orderRank)] | order(orderRank asc)[0].orderRank`,
  );
  return orderRankBefore(first ?? null);
}

function localized(v: unknown): Record<string, string> | null {
  if (!v || typeof v !== 'object') return null;
  const src = v as Record<string, unknown>;
  const out: Record<string, string> = {};
  const tr = str(src.tr, 3000)?.trim();
  const en = str(src.en, 3000)?.trim();
  if (tr) out.tr = tr;
  if (en) out.en = en;
  return Object.keys(out).length ? { _type: 'localizedText', ...out } : null;
}

/** Whitelist + coerce editor fields into productionProject values. */
export function sanitizeProductionFields(input: unknown): Record<string, unknown> {
  const src = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  const has = (k: string) => Object.prototype.hasOwnProperty.call(src, k);

  for (const key of ['brand', 'title', 'agency', 'imageAlt'] as const) {
    if (has(key)) out[key] = str(src[key], key === 'imageAlt' ? 300 : 200)?.trim() || null;
  }
  if (has('slug')) {
    const slug = slugifyTr(str(src.slug, 120) ?? '').slice(0, 80);
    out.slug = slug ? { _type: 'slug', current: slug } : null;
  }
  if (has('year')) {
    const y = typeof src.year === 'number' ? Math.round(src.year) : NaN;
    out.year = y >= 2000 && y <= 2100 ? y : null;
  }
  if (has('description')) out.description = localized(src.description);
  if (has('images')) {
    out.images = (sanitizeImages(src.images) ?? []).map((i) => {
      const { alt, ...rest } = i;
      void alt;
      return rest;
    });
  }
  if (has('photographers')) out.photographers = refList(src.photographers);
  if (has('retouchers')) out.retouchers = refList(src.retouchers);
  for (const [k, v] of Object.entries(out)) if (Array.isArray(v) && v.length === 0) out[k] = null;
  return out;
}

export async function productionPublishProblems(id: string): Promise<string[]> {
  const { doc } = await getDocWithDraft<ProductionDocRaw>(id);
  if (!doc) return ['Belge bulunamadı.'];
  const problems: string[] = [];
  if (!doc.brand?.trim()) problems.push('Marka zorunlu.');
  if (!doc.title?.trim()) problems.push('Proje başlığı zorunlu.');
  if (!doc.images?.length) problems.push('En az bir görsel ekleyin.');
  const slug = doc.slug?.current;
  if (!slug) problems.push('Slug zorunlu.');
  else if (!(await isSlugAvailable(PRODUCTION_TYPE, slug, id))) problems.push('Bu slug başka bir projede kullanılıyor.');
  return problems;
}
