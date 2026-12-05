'use server';

import { assertCan, requireAdmin } from '@/lib/admin/auth';
import { emptyTrash, purgeTrash, restoreTrash } from '@/lib/admin/trash';
import type { BulkResult } from '@/lib/admin/types';

const message = (e: unknown) => (e instanceof Error ? e.message : 'Beklenmeyen hata.');

export interface RestoreOutcome {
  ok: boolean;
  error?: string;
  warnings?: string[];
  originalId?: string;
  originalType?: string;
  asDraft?: boolean;
}

export async function restoreTrashAction(trashId: string): Promise<RestoreOutcome> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'trash.restore');
    const r = await restoreTrash(trashId, user);
    return { ok: true, warnings: r.warnings, originalId: r.originalId, originalType: r.originalType, asDraft: r.asDraft };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

/** Restores each selected item on its own; one failure does not stop the rest. */
export async function restoreTrashBulkAction(ids: string[]): Promise<BulkResult & { warnings: string[] }> {
  const user = await requireAdmin();
  const result: BulkResult & { warnings: string[] } = { ok: false, done: [], failed: [], warnings: [] };
  try {
    assertCan(user, 'trash.restore');
    if (!Array.isArray(ids) || ids.length > 100) throw new Error('Tek seferde en fazla 100 öğe geri yüklenebilir.');
    for (const id of [...new Set(ids)]) {
      try {
        const r = await restoreTrash(id, user);
        result.done.push(id);
        result.warnings.push(...r.warnings);
      } catch (e) {
        result.failed.push({ id: String(id), label: String(id), error: message(e) });
      }
    }
    result.ok = result.failed.length === 0;
    result.warnings = [...new Set(result.warnings)];
    return result;
  } catch (e) {
    return { ok: false, done: [], failed: [{ id: '', label: '', error: message(e) }], warnings: [] };
  }
}

export async function purgeTrashAction(ids: string[]): Promise<{ ok: boolean; error?: string; purged?: number }> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'trash.purge');
    const { purged } = await purgeTrash(ids, user);
    return { ok: true, purged };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function emptyTrashAction(): Promise<{ ok: boolean; error?: string; purged?: number }> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'trash.purge');
    const { purged } = await emptyTrash(user);
    return { ok: true, purged };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}
