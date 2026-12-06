'use server';

import { assertCan, requireAdmin } from '@/lib/admin/auth';
import { assertDocId, discardDraft, patchLive, publishDocument, saveDraftFields, unpublishDocument } from '@/lib/admin/docs';
import {
  getProductionProject,
  newProductionRank,
  PRODUCTION_TYPE,
  productionExists,
  productionPublishProblems,
  sanitizeProductionFields,
} from '@/lib/admin/production';
import { message, ORDER_RANK_RE } from '@/lib/admin/sanitize';
import { trashDocument } from '@/lib/admin/trashCore';
import type { SaveResult } from '@/lib/admin/types';
import { getWorkSeoRaw } from '@/lib/admin/workSeo';
import {
  hasSeoKey,
  productionSeoToForm,
  sanitizeProductionSeo,
  withoutSeo,
  type ProductionEditorForm,
} from '@/lib/admin/workSeo.shared';

interface Outcome {
  ok: boolean;
  error?: string;
}

/** Autosave: field-level patch of the draft. A brand-new project also gets its rank. */
export async function saveProductionDraft(id: string, fields: Partial<ProductionEditorForm>): Promise<SaveResult> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'content.edit');
    assertDocId(id);
    const clean = sanitizeProductionFields(withoutSeo(fields));
    // Optional per-project SEO object (lib/admin/workSeo.shared.ts); null unsets it.
    if (hasSeoKey(fields)) clean.seo = sanitizeProductionSeo(fields.seo);
    if (!(await productionExists(id))) clean.orderRank = await newProductionRank();
    if (Object.keys(clean).length === 0) return { ok: true, savedAt: new Date().toISOString() };
    const { savedAt } = await saveDraftFields(id, PRODUCTION_TYPE, clean);
    return { ok: true, savedAt };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function publishProduction(id: string): Promise<Outcome> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'content.publish');
    assertDocId(id);
    const problems = await productionPublishProblems(id);
    if (problems.length) return { ok: false, error: problems.join(' ') };
    await publishDocument(id, PRODUCTION_TYPE, user);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function discardProductionDraft(id: string): Promise<Outcome & { values?: ProductionEditorForm | null }> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'content.edit');
    assertDocId(id);
    await discardDraft(id, PRODUCTION_TYPE);
    const [data, seo] = await Promise.all([getProductionProject(id), getWorkSeoRaw(id, PRODUCTION_TYPE)]);
    return { ok: true, values: data ? { ...data.form, seo: productionSeoToForm(seo) } : null };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

/** Moves the document to the trash (restorable for 30 days). Export name kept for compatibility. */
export async function deleteProduction(id: string): Promise<Outcome> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'content.trash');
    assertDocId(id);
    await trashDocument(id, PRODUCTION_TYPE, user);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function setProductionOrder(id: string, rank: string): Promise<Outcome> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'content.reorder');
    assertDocId(id);
    if (typeof rank !== 'string' || !ORDER_RANK_RE.test(rank)) return { ok: false, error: 'Geçersiz sıra değeri.' };
    await patchLive(id, PRODUCTION_TYPE, { orderRank: rank });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

/** Take the project offline; it stays as a draft. */
export async function unpublishProduction(id: string): Promise<Outcome> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'content.unpublish');
    assertDocId(id);
    await unpublishDocument(id, PRODUCTION_TYPE, user);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}
