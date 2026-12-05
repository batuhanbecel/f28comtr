'use server';

import { requireAdmin } from '@/lib/admin/auth';
import { assertDocId, deleteDocument, discardDraft, patchLive, publishDocument, saveDraftFields } from '@/lib/admin/docs';
import {
  getProductionProject,
  newProductionRank,
  PRODUCTION_TYPE,
  productionExists,
  productionPublishProblems,
  sanitizeProductionFields,
} from '@/lib/admin/production';
import type { ProductionForm } from '@/lib/admin/production.shared';
import { message, ORDER_RANK_RE } from '@/lib/admin/sanitize';
import type { SaveResult } from '@/lib/admin/types';

interface Outcome {
  ok: boolean;
  error?: string;
}

/** Autosave: field-level patch of the draft. A brand-new project also gets its rank. */
export async function saveProductionDraft(id: string, fields: Partial<ProductionForm>): Promise<SaveResult> {
  await requireAdmin();
  try {
    assertDocId(id);
    const clean = sanitizeProductionFields(fields);
    if (!(await productionExists(id))) clean.orderRank = await newProductionRank();
    if (Object.keys(clean).length === 0) return { ok: true, savedAt: new Date().toISOString() };
    const { savedAt } = await saveDraftFields(id, PRODUCTION_TYPE, clean);
    return { ok: true, savedAt };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function publishProduction(id: string): Promise<Outcome> {
  await requireAdmin();
  try {
    assertDocId(id);
    const problems = await productionPublishProblems(id);
    if (problems.length) return { ok: false, error: problems.join(' ') };
    await publishDocument(id, PRODUCTION_TYPE);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function discardProductionDraft(id: string): Promise<Outcome & { values?: ProductionForm | null }> {
  await requireAdmin();
  try {
    assertDocId(id);
    await discardDraft(id, PRODUCTION_TYPE);
    const data = await getProductionProject(id);
    return { ok: true, values: data ? data.form : null };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function deleteProduction(id: string): Promise<Outcome> {
  await requireAdmin();
  try {
    assertDocId(id);
    await deleteDocument(id, PRODUCTION_TYPE);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function setProductionOrder(id: string, rank: string): Promise<Outcome> {
  await requireAdmin();
  try {
    assertDocId(id);
    if (typeof rank !== 'string' || !ORDER_RANK_RE.test(rank)) return { ok: false, error: 'Geçersiz sıra değeri.' };
    await patchLive(id, PRODUCTION_TYPE, { orderRank: rank });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}
