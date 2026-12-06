'use server';

import { assertCan, requireAdmin } from '@/lib/admin/auth';
import { saveRedirect, setRedirectsEnabled, trashRedirects, type SaveRedirectResult } from '@/lib/admin/redirects';
import type { BulkResult } from '@/lib/admin/types';

const message = (e: unknown) => (e instanceof Error ? e.message : 'Beklenmeyen hata.');
const bulkFail = (e: unknown): BulkResult => ({ ok: false, done: [], failed: [{ id: '', label: 'Toplu işlem', error: message(e) }] });

/** Create (`id` null) or update a redirect. Field errors come back in `fields`. */
export async function saveRedirectAction(id: string | null, input: unknown): Promise<SaveRedirectResult> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'redirects.manage');
    if (id !== null && typeof id !== 'string') return { ok: false, error: 'Geçersiz belge kimliği' };
    return await saveRedirect(user, id, input);
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function setRedirectsEnabledAction(ids: unknown, enabled: unknown): Promise<BulkResult> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'redirects.manage');
    if (typeof enabled !== 'boolean') return bulkFail(new Error('Geçersiz işlem.'));
    return await setRedirectsEnabled(user, ids, enabled);
  } catch (e) {
    return bulkFail(e);
  }
}

/** Delete = trash (restorable for 30 days from Çöp Kutusu). */
export async function trashRedirectsAction(ids: unknown): Promise<BulkResult> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'redirects.manage');
    return await trashRedirects(user, ids);
  } catch (e) {
    return bulkFail(e);
  }
}
