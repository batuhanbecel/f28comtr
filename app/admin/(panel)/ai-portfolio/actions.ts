'use server';

import {
  bulkSetTags,
  cleanAssetIds,
  cleanIds,
  cleanTagText,
  createPortfolioItems,
  countSceneUsage,
  createTag,
  deleteTag,
  PORTFOLIO_TYPE,
  updateTag,
} from '@/lib/admin/aiPortfolio';
import type { PortfolioItem, PortfolioTag } from '@/lib/admin/aiPortfolio.shared';
import { assertCan, requireAdmin } from '@/lib/admin/auth';
import { assertDocId, docLabel, patchLive, publishDocument } from '@/lib/admin/docs';
import { isPlainId, message, ORDER_RANK_RE } from '@/lib/admin/sanitize';
import { trashDocument } from '@/lib/admin/trashCore';
import type { BulkResult } from '@/lib/admin/types';

type Result<T = undefined> = ({ ok: true } & (T extends undefined ? object : { data: T })) | { ok: false; error: string };

const fail = (e: unknown): { ok: false; error: string } => ({ ok: false, error: message(e) });

/** One item per uploaded asset, on top of the list; `tagIds` pre-tags the batch. */
export async function createPortfolioItemsAction(assetIds: string[], tagIds: string[]): Promise<Result<PortfolioItem[]>> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'portfolio.manage');
    const assets = cleanAssetIds(assetIds);
    if (assets.length === 0) return { ok: false, error: 'Geçerli görsel yok.' };
    return { ok: true, data: await createPortfolioItems(assets, cleanIds(tagIds, 20)) };
  } catch (e) {
    return fail(e);
  }
}

/** Reorder: new lexorank written to the item (applies immediately). */
export async function setPortfolioOrder(id: string, rank: string): Promise<Result> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'portfolio.manage');
    assertCan(user, 'content.reorder');
    assertDocId(id);
    if (typeof rank !== 'string' || !ORDER_RANK_RE.test(rank)) return { ok: false, error: 'Geçersiz sıra değeri.' };
    await patchLive(id, PORTFOLIO_TYPE, { orderRank: rank });
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function bulkTagAction(ids: string[], add: string[], remove: string[]): Promise<Result> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'portfolio.manage');
    const items = cleanIds(ids);
    if (items.length === 0) return { ok: false, error: 'Görsel seçilmedi.' };
    await bulkSetTags(items, cleanIds(add, 20), cleanIds(remove, 20));
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/**
 * Moves items to the trash one by one. With `detachFromScene` an item used in
 * the home AI scene is removed from it in the same transaction; without it
 * such items fail with the referrer message.
 */
export async function deletePortfolioItemsAction(ids: string[], detachFromScene = false): Promise<BulkResult> {
  const user = await requireAdmin();
  const result: BulkResult = { ok: false, done: [], failed: [] };
  try {
    assertCan(user, 'portfolio.manage');
    assertCan(user, 'content.trash');
    const items = cleanIds(ids);
    if (items.length === 0) return { ...result, failed: [{ id: '', label: '', error: 'Görsel seçilmedi.' }] };
    for (const id of items) {
      try {
        await trashDocument(id, PORTFOLIO_TYPE, user, { detachFromScene: detachFromScene === true });
        result.done.push(id);
      } catch (e) {
        result.failed.push({ id, label: docLabel(null, PORTFOLIO_TYPE), error: message(e) });
      }
    }
  } catch (e) {
    result.failed.push({ id: '', label: '', error: message(e) });
  }
  result.ok = result.failed.length === 0;
  return result;
}

/** Number of the given items used in the home AI scene (for the delete confirm). */
export async function scenePortfolioUsage(ids: string[]): Promise<number> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'portfolio.manage');
    return await countSceneUsage(cleanIds(ids));
  } catch {
    return 0;
  }
}

/** Publishes the drafts of the given items (Studio-made or edited). */
export async function publishPortfolioDraftsAction(ids: string[]): Promise<BulkResult> {
  const user = await requireAdmin();
  const result: BulkResult = { ok: false, done: [], failed: [] };
  try {
    assertCan(user, 'portfolio.manage');
    assertCan(user, 'content.publish');
    const items = cleanIds(ids);
    if (items.length === 0) return { ...result, failed: [{ id: '', label: '', error: 'Görsel seçilmedi.' }] };
    for (const id of items) {
      try {
        await publishDocument(id, PORTFOLIO_TYPE, user);
        result.done.push(id);
      } catch (e) {
        result.failed.push({ id, label: docLabel(null, PORTFOLIO_TYPE), error: message(e) });
      }
    }
  } catch (e) {
    result.failed.push({ id: '', label: '', error: message(e) });
  }
  result.ok = result.failed.length === 0;
  return result;
}

export async function createTagAction(en: string, tr: string): Promise<Result<PortfolioTag>> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'portfolio.manage');
    const e = cleanTagText(en);
    if (!e) return { ok: false, error: 'İngilizce etiket adı zorunlu.' };
    return { ok: true, data: await createTag(e, cleanTagText(tr) ?? e) };
  } catch (e) {
    return fail(e);
  }
}

export async function updateTagAction(id: string, en: string, tr: string): Promise<Result> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'portfolio.manage');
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
  const user = await requireAdmin();
  try {
    assertCan(user, 'portfolio.manage');
    if (!isPlainId(id)) return { ok: false, error: 'Geçersiz etiket.' };
    await deleteTag(id);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}
