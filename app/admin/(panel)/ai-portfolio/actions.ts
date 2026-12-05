'use server';

import {
  bulkSetTags,
  cleanAssetIds,
  cleanIds,
  cleanTagText,
  createPortfolioItems,
  createTag,
  deletePortfolioItems,
  deleteTag,
  PORTFOLIO_TYPE,
  updateTag,
} from '@/lib/admin/aiPortfolio';
import type { PortfolioItem, PortfolioTag } from '@/lib/admin/aiPortfolio.shared';
import { requireAdmin } from '@/lib/admin/auth';
import { assertDocId, patchLive } from '@/lib/admin/docs';
import { isPlainId, message, ORDER_RANK_RE } from '@/lib/admin/sanitize';

type Result<T = undefined> = ({ ok: true } & (T extends undefined ? object : { data: T })) | { ok: false; error: string };

const fail = (e: unknown): { ok: false; error: string } => ({ ok: false, error: message(e) });

/** One item per uploaded asset, on top of the list; `tagIds` pre-tags the batch. */
export async function createPortfolioItemsAction(assetIds: string[], tagIds: string[]): Promise<Result<PortfolioItem[]>> {
  await requireAdmin();
  try {
    const assets = cleanAssetIds(assetIds);
    if (assets.length === 0) return { ok: false, error: 'Geçerli görsel yok.' };
    return { ok: true, data: await createPortfolioItems(assets, cleanIds(tagIds, 20)) };
  } catch (e) {
    return fail(e);
  }
}

/** Reorder: new lexorank written to the item (applies immediately). */
export async function setPortfolioOrder(id: string, rank: string): Promise<Result> {
  await requireAdmin();
  try {
    assertDocId(id);
    if (typeof rank !== 'string' || !ORDER_RANK_RE.test(rank)) return { ok: false, error: 'Geçersiz sıra değeri.' };
    await patchLive(id, PORTFOLIO_TYPE, { orderRank: rank });
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function bulkTagAction(ids: string[], add: string[], remove: string[]): Promise<Result> {
  await requireAdmin();
  try {
    const items = cleanIds(ids);
    if (items.length === 0) return { ok: false, error: 'Görsel seçilmedi.' };
    await bulkSetTags(items, cleanIds(add, 20), cleanIds(remove, 20));
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function deletePortfolioItemsAction(ids: string[]): Promise<Result> {
  await requireAdmin();
  try {
    const items = cleanIds(ids);
    if (items.length === 0) return { ok: false, error: 'Görsel seçilmedi.' };
    await deletePortfolioItems(items);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function createTagAction(en: string, tr: string): Promise<Result<PortfolioTag>> {
  await requireAdmin();
  try {
    const e = cleanTagText(en);
    if (!e) return { ok: false, error: 'İngilizce etiket adı zorunlu.' };
    return { ok: true, data: await createTag(e, cleanTagText(tr) ?? e) };
  } catch (e) {
    return fail(e);
  }
}

export async function updateTagAction(id: string, en: string, tr: string): Promise<Result> {
  await requireAdmin();
  try {
    if (!isPlainId(id)) return { ok: false, error: 'Geçersiz etiket.' };
    const e = cleanTagText(en);
    if (!e) return { ok: false, error: 'İngilizce etiket adı zorunlu.' };
    await updateTag(id, e, cleanTagText(tr) ?? e);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteTagAction(id: string): Promise<Result> {
  await requireAdmin();
  try {
    if (!isPlainId(id)) return { ok: false, error: 'Geçersiz etiket.' };
    await deleteTag(id);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}
