import 'server-only';

import { orderRankBetween } from '@/sanity/lib/lexorank';

import { PORTFOLIO_MAX_BULK, type PortfolioItem, type PortfolioTag } from './aiPortfolio.shared';
import { adminClient } from './client';
import { revalidateDocument } from './docs';
import { randomKey } from './image';
import { isPlainId, str } from './sanitize';
import { docStatus } from './types';

export const PORTFOLIO_TYPE = 'aiPortfolioItem';
export const TAG_TYPE = 'aiTag';

const ASSET_RE = /^image-[a-f0-9]+-\d+x\d+-[a-z0-9]+$/i;

interface RawPortfolioRow {
  _id: string;
  assetRef?: string;
  orderRank?: string;
  tagIds?: (string | null)[] | null;
}

/**
 * Pure: published + draft rows merged per published id (the draft wins for
 * display), with their status, sorted by orderRank.
 */
export function mergePortfolioRows(rows: RawPortfolioRow[]): PortfolioItem[] {
  const byId = new Map<string, { published?: RawPortfolioRow; draft?: RawPortfolioRow }>();
  for (const r of rows) {
    const isDraft = r._id.startsWith('drafts.');
    const id = isDraft ? r._id.slice('drafts.'.length) : r._id;
    const entry = byId.get(id) ?? {};
    if (isDraft) entry.draft = r;
    else entry.published = r;
    byId.set(id, entry);
  }
  const items: PortfolioItem[] = [];
  for (const [id, { published, draft }] of byId) {
    const shown = draft?.assetRef ? draft : published;
    if (!shown?.assetRef) continue;
    items.push({
      _id: id,
      assetRef: shown.assetRef,
      orderRank: shown.orderRank ?? published?.orderRank ?? '',
      tagIds: (shown.tagIds ?? []).filter((t): t is string => Boolean(t)),
      status: docStatus(Boolean(draft), Boolean(published)),
    });
  }
  return items.sort((a, b) => (a.orderRank < b.orderRank ? -1 : a.orderRank > b.orderRank ? 1 : 0));
}

/** Portfolio items in site order, including Studio-only drafts (status 'draft'). */
export async function listPortfolioItems(): Promise<PortfolioItem[]> {
  const rows = await adminClient().fetch<RawPortfolioRow[]>(
    `*[_type == "aiPortfolioItem" && defined(image.asset)]{
      _id, "assetRef": image.asset._ref, orderRank, "tagIds": tags[]._ref
    }`,
  );
  return mergePortfolioRows(rows);
}

/** How many of `ids` are used in the home AI scene (published or draft home copy). */
export async function countSceneUsage(ids: string[]): Promise<number> {
  if (ids.length === 0) return 0;
  const refs = await adminClient().fetch<(string | null)[]>(
    `*[_id in ["homeV2PageCopy", "drafts.homeV2PageCopy"]].aiSceneItems[_ref in $ids]._ref`,
    { ids },
  );
  return new Set(refs.filter(Boolean)).size;
}

export async function listPortfolioTags(): Promise<PortfolioTag[]> {
  const rows = await adminClient().fetch<{ _id: string; en?: string; tr?: string; count: number }[]>(
    `*[_type == "aiTag" && !(_id in path("drafts.**"))] | order(en asc){
      _id, en, tr, "count": count(*[_type == "aiPortfolioItem" && !(_id in path("drafts.**")) && references(^._id)])
    }`,
  );
  return rows.map((r) => ({ _id: r._id, en: r.en ?? '', tr: r.tr ?? '', count: r.count }));
}

export function cleanIds(v: unknown, max = PORTFOLIO_MAX_BULK): string[] {
  if (!Array.isArray(v)) return [];
  return Array.from(new Set(v.filter(isPlainId))).slice(0, max);
}

export function cleanAssetIds(v: unknown, max = PORTFOLIO_MAX_BULK): string[] {
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is string => typeof x === 'string' && ASSET_RE.test(x)).slice(0, max);
}

export function cleanTagText(v: unknown): string | null {
  const t = str(v, 80)?.trim();
  return t ? t : null;
}

const tagRef = (id: string) => ({ _type: 'reference' as const, _ref: id, _key: randomKey() });

/**
 * Create one published item per asset at the top of the list (selection order
 * kept), optionally pre-tagged. Returns the new items.
 */
export async function createPortfolioItems(assetIds: string[], tagIds: string[]): Promise<PortfolioItem[]> {
  const client = adminClient();
  const first = await client.fetch<string | null>(
    `*[_type == "aiPortfolioItem" && !(_id in path("drafts.**")) && defined(orderRank)] | order(orderRank asc)[0].orderRank`,
  );
  // Ranks r0 < r1 < … < first, so the batch lands on top in selection order.
  const ranks: string[] = [];
  let prev: string | null = null;
  for (let i = 0; i < assetIds.length; i++) {
    const next: string = (() => {
      try {
        return orderRankBetween(prev, first ?? null);
      } catch {
        return orderRankBetween(prev, null);
      }
    })();
    ranks.push(next);
    prev = next;
  }
  const tx = client.transaction();
  const created: PortfolioItem[] = [];
  assetIds.forEach((assetRef, i) => {
    const _id = `aiPortfolioItem-${randomKey()}${randomKey()}`;
    tx.create({
      _id,
      _type: PORTFOLIO_TYPE,
      orderRank: ranks[i],
      image: { _type: 'image', asset: { _type: 'reference', _ref: assetRef } },
      ...(tagIds.length ? { tags: tagIds.map(tagRef) } : {}),
    });
    created.push({ _id, assetRef, orderRank: ranks[i], tagIds, status: 'published' });
  });
  await tx.commit({ visibility: 'sync' });
  revalidateDocument({ _type: PORTFOLIO_TYPE });
  return created;
}

/** Add / remove tags on many items (published and any draft). */
export async function bulkSetTags(ids: string[], add: string[], remove: string[]): Promise<void> {
  const client = adminClient();
  const all = ids.flatMap((id) => [id, `drafts.${id}`]);
  const docs = await client.fetch<{ _id: string; tags?: { _ref: string; _key?: string }[] }[]>(
    `*[_id in $all && _type == "aiPortfolioItem"]{_id, tags}`,
    { all },
  );
  const tx = client.transaction();
  for (const d of docs) {
    const current = (d.tags ?? []).filter((t) => !remove.includes(t._ref));
    const have = new Set(current.map((t) => t._ref));
    const next = [...current.map((t) => ({ _type: 'reference' as const, _ref: t._ref, _key: t._key ?? randomKey() })), ...add.filter((a) => !have.has(a)).map(tagRef)];
    tx.patch(d._id, (p) => (next.length ? p.set({ tags: next }) : p.unset(['tags'])));
  }
  await tx.commit({ visibility: 'sync' });
  revalidateDocument({ _type: PORTFOLIO_TYPE });
}

export async function createTag(en: string, tr: string): Promise<PortfolioTag> {
  const dup = await adminClient().fetch<number>(`count(*[_type == "aiTag" && lower(en) == lower($en)])`, { en });
  if (dup > 0) throw new Error('Bu etiket zaten var.');
  const doc = await adminClient().create({ _type: TAG_TYPE, en, tr: tr || en }, { visibility: 'sync' });
  return { _id: doc._id, en, tr: tr || en, count: 0 };
}

export async function updateTag(id: string, en: string, tr: string): Promise<void> {
  const client = adminClient();
  const dup = await client.fetch<number>(`count(*[_type == "aiTag" && lower(en) == lower($en) && !(_id in [$id, $draft])])`, {
    en,
    id,
    draft: `drafts.${id}`,
  });
  if (dup > 0) throw new Error('Bu etiket adı başka bir etikette var.');
  const docs = await client.fetch<string[]>(`*[_id in [$id, $draft] && _type == "aiTag"]._id`, { id, draft: `drafts.${id}` });
  if (docs.length === 0) throw new Error('Etiket bulunamadı.');
  const tx = client.transaction();
  for (const d of docs) tx.patch(d, (p) => p.set({ en, tr: tr || en }));
  await tx.commit({ visibility: 'sync' });
  revalidateDocument({ _type: PORTFOLIO_TYPE });
}

/** Remove the tag from every item, then delete it. */
export async function deleteTag(id: string): Promise<void> {
  const client = adminClient();
  const refs = await client.fetch<string[]>(`*[_type == "aiPortfolioItem" && references($id)]._id`, { id });
  const docs = await client.fetch<string[]>(`*[_id in [$id, $draft] && _type == "aiTag"]._id`, { id, draft: `drafts.${id}` });
  const tx = client.transaction();
  for (const ref of refs) tx.patch(ref, (p) => p.unset([`tags[_ref=="${id}"]`]));
  for (const d of docs) tx.delete(d);
  await tx.commit({ visibility: 'sync' });
  revalidateDocument({ _type: PORTFOLIO_TYPE });
}
