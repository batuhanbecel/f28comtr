'use server';

import { assertCan, requireAdmin } from '@/lib/admin/auth';
import { bulkDeleteUnused, deleteAsset, listMedia, updateMeta } from '@/lib/admin/media';
import {
  ASSET_ID_RE,
  isMediaFilter,
  isMediaSort,
  MEDIA_PAGE_SIZE,
  PICKER_PAGE_SIZE,
  type MediaMeta,
  type MediaPage,
} from '@/lib/admin/media.shared';
import type { ActionResult, BulkResult } from '@/lib/admin/types';

const message = (e: unknown) => (e instanceof Error ? e.message : 'Beklenmeyen hata.');
const INVALID = 'Geçersiz görsel.';
const MAX_BULK = 100;

function asPage(v: unknown): number {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 && n < 100_000 ? n : 1;
}

function asQuery(v: unknown): string {
  return typeof v === 'string' ? v.slice(0, 120) : '';
}

export async function listMediaAction(input: {
  q?: string;
  filter?: string;
  sort?: string;
  page?: number;
}): Promise<ActionResult<MediaPage>> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'media.view');
    const data = await listMedia({
      q: asQuery(input?.q),
      filter: isMediaFilter(input?.filter) ? input.filter : 'all',
      sort: isMediaSort(input?.sort) ? input.sort : 'new',
      page: asPage(input?.page),
      pageSize: MEDIA_PAGE_SIZE,
    });
    return { ok: true, data };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

/** Picker search: newest first, 24 per page. */
export async function pickerSearchAction(input: { q?: string; page?: number }): Promise<ActionResult<MediaPage>> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'media.view');
    const data = await listMedia({
      q: asQuery(input?.q),
      filter: 'all',
      sort: 'new',
      page: asPage(input?.page),
      pageSize: PICKER_PAGE_SIZE,
    });
    return { ok: true, data };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function updateMediaMetaAction(id: string, meta: unknown): Promise<ActionResult<MediaMeta>> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'media.edit');
    if (typeof id !== 'string' || !ASSET_ID_RE.test(id)) throw new Error(INVALID);
    const data = await updateMeta(id, meta, user);
    return { ok: true, data };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function deleteMediaAction(id: string): Promise<ActionResult> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'media.delete');
    if (typeof id !== 'string' || !ASSET_ID_RE.test(id)) throw new Error(INVALID);
    await deleteAsset(id, user);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function bulkDeleteMediaAction(ids: string[]): Promise<BulkResult & { error?: string }> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'media.delete');
    if (!Array.isArray(ids) || ids.length === 0) throw new Error('Görsel seçilmedi.');
    if (ids.length > MAX_BULK) throw new Error(`Tek seferde en fazla ${MAX_BULK} görsel silinebilir.`);
    if (!ids.every((id) => typeof id === 'string' && ASSET_ID_RE.test(id))) throw new Error(INVALID);
    return await bulkDeleteUnused(ids, user);
  } catch (e) {
    return { ok: false, done: [], failed: [], error: message(e) };
  }
}
