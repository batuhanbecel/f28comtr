'use server';

import {
  AI_WORK_TYPE,
  aiWorkExists,
  aiWorkPublishProblems,
  getAiWork,
  newAiWorkRank,
  ORDER_RANK_RE,
  sanitizeAiWorkFields,
} from '@/lib/admin/aiWorks';
import { assertCan, requireAdmin } from '@/lib/admin/auth';
import { assertDocId, discardDraft, patchLive, publishDocument, saveDraftFields, unpublishDocument } from '@/lib/admin/docs';
import { trashDocument } from '@/lib/admin/trashCore';
import type { SaveResult } from '@/lib/admin/types';
import { getWorkSeoRaw } from '@/lib/admin/workSeo';
import { aiWorkSeoToForm, hasSeoKey, sanitizeAiWorkSeo, withoutSeo, type AiWorkEditorForm } from '@/lib/admin/workSeo.shared';

interface Outcome {
  ok: boolean;
  error?: string;
}

const message = (e: unknown) => (e instanceof Error ? e.message : 'Beklenmeyen hata.');

/** Autosave: field-level patch of the draft. A brand-new work also gets its rank and default category. */
export async function saveAiWorkDraft(id: string, fields: Partial<AiWorkEditorForm>): Promise<SaveResult> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'content.edit');
    assertDocId(id);
    const clean = sanitizeAiWorkFields(withoutSeo(fields));
    // Optional per-work SEO object (lib/admin/workSeo.shared.ts); null unsets it.
    if (hasSeoKey(fields)) clean.seo = sanitizeAiWorkSeo(fields.seo);
    if (!(await aiWorkExists(id))) {
      clean.orderRank = await newAiWorkRank();
      clean.category ??= 'fullAi';
    }
    if (Object.keys(clean).length === 0) return { ok: true, savedAt: new Date().toISOString() };
    const { savedAt } = await saveDraftFields(id, AI_WORK_TYPE, clean);
    return { ok: true, savedAt };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function publishAiWork(id: string): Promise<Outcome> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'content.publish');
    assertDocId(id);
    const problems = await aiWorkPublishProblems(id);
    if (problems.length) return { ok: false, error: problems.join(' ') };
    await publishDocument(id, AI_WORK_TYPE, user);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

/** Drop the draft. Returns the published values, or null when nothing is left. */
export async function discardAiWorkDraft(id: string): Promise<Outcome & { values?: AiWorkEditorForm | null }> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'content.edit');
    assertDocId(id);
    await discardDraft(id, AI_WORK_TYPE);
    const [data, seo] = await Promise.all([getAiWork(id), getWorkSeoRaw(id, AI_WORK_TYPE)]);
    return { ok: true, values: data ? { ...data.form, seo: aiWorkSeoToForm(seo) } : null };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

/** Moves the document to the trash (restorable for 30 days). Export name kept for compatibility. */
export async function deleteAiWork(id: string): Promise<Outcome> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'content.trash');
    assertDocId(id);
    await trashDocument(id, AI_WORK_TYPE, user);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

/** Reorder: write the new lexorank to the published doc and its draft (applies immediately). */
export async function setAiWorkOrder(id: string, rank: string): Promise<Outcome> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'content.reorder');
    assertDocId(id);
    if (typeof rank !== 'string' || !ORDER_RANK_RE.test(rank)) return { ok: false, error: 'Geçersiz sıra değeri.' };
    await patchLive(id, AI_WORK_TYPE, { orderRank: rank });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

/** Take the work offline; it stays as a draft. */
export async function unpublishAiWork(id: string): Promise<Outcome> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'content.unpublish');
    assertDocId(id);
    await unpublishDocument(id, AI_WORK_TYPE, user);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}
