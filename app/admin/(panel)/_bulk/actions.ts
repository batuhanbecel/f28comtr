'use server';

import { logActivity } from '@/lib/admin/activity';
import { assertCan, requireAdmin } from '@/lib/admin/auth';
import { assertDocId, getDocWithDraft, docLabel, publishDocument, unpublishDocument } from '@/lib/admin/docs';
import { isListType, type ListType } from '@/lib/admin/lists.shared';
import type { Capability } from '@/lib/admin/permissions';
import { publishProblemsFor } from '@/lib/admin/publishChecks';
import { trashDocument } from '@/lib/admin/trashCore';
import type { BulkResult } from '@/lib/admin/types';

const BULK_MAX = 100;

type Bulk = 'publish' | 'trash' | 'unpublish';

const GENERIC = 'Toplu işlem';

const caps = (type: ListType, op: Bulk): Capability[] => {
  const base: Capability = op === 'publish' ? 'content.publish' : op === 'trash' ? 'content.trash' : 'content.unpublish';
  // SEO documents are edited with their own capability on top of the generic one.
  return type === 'seoOverride' && op !== 'trash' ? ['seo.edit', base] : [base];
};

const message = (e: unknown) => (e instanceof Error ? e.message : 'Beklenmeyen hata.');

async function labelOf(id: string, type: ListType): Promise<string> {
  try {
    const { doc } = await getDocWithDraft<Record<string, unknown>>(id);
    return docLabel(doc, type) || id;
  } catch {
    return id;
  }
}

/** Shared by the three bulk actions: auth first, validate, then run each id on its own so one failure never stops the batch. */
async function runBulk(type: unknown, ids: unknown, op: Bulk): Promise<BulkResult> {
  const user = await requireAdmin();
  const fail = (error: string): BulkResult => ({ ok: false, done: [], failed: [{ id: '', label: GENERIC, error }] });
  let kind: ListType;
  let list: string[];
  try {
    if (!isListType(type)) return fail('Geçersiz içerik türü.');
    kind = type;
    for (const cap of caps(kind, op)) assertCan(user, cap);
    if (!Array.isArray(ids)) return fail('Geçersiz seçim.');
    if (ids.length > BULK_MAX) return fail(`En fazla ${BULK_MAX} öğe seçilebilir.`);
    list = [...new Set(ids.map((id) => assertDocId(id)))];
    if (list.length === 0) return fail('Öğe seçilmedi.');
  } catch (e) {
    return fail(message(e));
  }

  const done: string[] = [];
  const failed: BulkResult['failed'] = [];
  for (const id of list) {
    try {
      if (op === 'publish') {
        // publishDocument is a no-op without a draft: report it instead of counting a publish.
        const { hasDraft } = await getDocWithDraft(id);
        if (!hasDraft) throw new Error('Yayınlanacak değişiklik yok.');
        const problems = await publishProblemsFor(kind, id);
        if (problems.length) throw new Error(problems.join(' '));
        await publishDocument(id, kind, user);
      } else if (op === 'unpublish') {
        await unpublishDocument(id, kind, user);
      } else {
        await trashDocument(id, kind, user);
      }
      done.push(id);
    } catch (e) {
      failed.push({ id, label: await labelOf(id, kind), error: message(e) });
    }
  }

  if (done.length > 0 && op !== 'unpublish') {
    logActivity(user, {
      action: op === 'publish' ? 'bulk_publish' : 'bulk_trash',
      targetType: kind,
      detail: `${done.length} öğe`,
    });
  }
  return { ok: failed.length === 0, done, failed };
}

export async function bulkPublish(type: ListType, ids: string[]): Promise<BulkResult> {
  return runBulk(type, ids, 'publish');
}

export async function bulkTrash(type: ListType, ids: string[]): Promise<BulkResult> {
  return runBulk(type, ids, 'trash');
}

export async function bulkUnpublish(type: ListType, ids: string[]): Promise<BulkResult> {
  return runBulk(type, ids, 'unpublish');
}
