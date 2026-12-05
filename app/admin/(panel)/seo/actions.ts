'use server';

import { assertCan, requireAdmin } from '@/lib/admin/auth';
import { assertDocId, discardDraft, publishDocument, saveDraftFields, unpublishDocument } from '@/lib/admin/docs';
import { trashDocument } from '@/lib/admin/trashCore';
import type { SaveResult } from '@/lib/admin/types';

import { getSeo, sanitizeSeoFields, seoPublishProblems, SEO_TYPE } from './data';
import type { SeoForm } from './shared';

interface Outcome {
  ok: boolean;
  error?: string;
  values?: SeoForm | null;
}

const message = (e: unknown) => (e instanceof Error ? e.message : 'Beklenmeyen hata.');

export async function saveSeoDraft(id: string, fields: Partial<SeoForm>): Promise<SaveResult> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'seo.edit');
    assertDocId(id);
    const clean = sanitizeSeoFields(fields);
    if (Object.keys(clean).length === 0) return { ok: true, savedAt: new Date().toISOString() };
    const { savedAt } = await saveDraftFields(id, SEO_TYPE, clean);
    return { ok: true, savedAt };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function publishSeo(id: string): Promise<Outcome> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'seo.edit');
    assertDocId(id);
    const problems = await seoPublishProblems(id);
    if (problems.length) return { ok: false, error: problems.join(' ') };
    await publishDocument(id, SEO_TYPE, user);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function discardSeoDraft(id: string): Promise<Outcome> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'seo.edit');
    assertDocId(id);
    await discardDraft(id, SEO_TYPE);
    const data = await getSeo(id);
    return { ok: true, values: data ? data.form : null };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

/** Moves the document to the trash (restorable for 30 days). Export name kept for compatibility. */
export async function deleteSeo(id: string): Promise<Outcome> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'seo.edit');
    assertDocId(id);
    await trashDocument(id, SEO_TYPE, user);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

/** Take the SEO override offline; it stays as a draft. */
export async function unpublishSeo(id: string): Promise<Outcome> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'seo.edit');
    assertDocId(id);
    await unpublishDocument(id, SEO_TYPE, user);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}
