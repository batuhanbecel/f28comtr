'use server';

import type { AiWorkForm } from '@/lib/admin/aiWork.shared';
import {
  AI_WORK_TYPE,
  aiWorkExists,
  aiWorkPublishProblems,
  getAiWork,
  newAiWorkRank,
  ORDER_RANK_RE,
  sanitizeAiWorkFields,
} from '@/lib/admin/aiWorks';
import { requireAdmin } from '@/lib/admin/auth';
import { assertDocId, deleteDocument, discardDraft, patchLive, publishDocument, saveDraftFields } from '@/lib/admin/docs';
import type { SaveResult } from '@/lib/admin/types';

interface Outcome {
  ok: boolean;
  error?: string;
}

const message = (e: unknown) => (e instanceof Error ? e.message : 'Beklenmeyen hata.');

/** Autosave: field-level patch of the draft. A brand-new work also gets its rank and default category. */
export async function saveAiWorkDraft(id: string, fields: Partial<AiWorkForm>): Promise<SaveResult> {
  await requireAdmin();
  try {
    assertDocId(id);
    const clean = sanitizeAiWorkFields(fields);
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
  await requireAdmin();
  try {
    assertDocId(id);
    const problems = await aiWorkPublishProblems(id);
    if (problems.length) return { ok: false, error: problems.join(' ') };
    await publishDocument(id, AI_WORK_TYPE);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

/** Drop the draft. Returns the published values, or null when nothing is left. */
export async function discardAiWorkDraft(id: string): Promise<Outcome & { values?: AiWorkForm | null }> {
  await requireAdmin();
  try {
    assertDocId(id);
    await discardDraft(id, AI_WORK_TYPE);
    const data = await getAiWork(id);
    return { ok: true, values: data ? data.form : null };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function deleteAiWork(id: string): Promise<Outcome> {
  await requireAdmin();
  try {
    assertDocId(id);
    await deleteDocument(id, AI_WORK_TYPE);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

/** Reorder: write the new lexorank to the published doc and its draft (applies immediately). */
export async function setAiWorkOrder(id: string, rank: string): Promise<Outcome> {
  await requireAdmin();
  try {
    assertDocId(id);
    if (typeof rank !== 'string' || !ORDER_RANK_RE.test(rank)) return { ok: false, error: 'Geçersiz sıra değeri.' };
    await patchLive(id, AI_WORK_TYPE, { orderRank: rank });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}
