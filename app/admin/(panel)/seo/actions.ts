'use server';

import { requireAdmin } from '@/lib/admin/auth';
import { assertDocId, deleteDocument, discardDraft, publishDocument, saveDraftFields } from '@/lib/admin/docs';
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
  await requireAdmin();
  try {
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
  await requireAdmin();
  try {
    assertDocId(id);
    const problems = await seoPublishProblems(id);
    if (problems.length) return { ok: false, error: problems.join(' ') };
    await publishDocument(id, SEO_TYPE);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function discardSeoDraft(id: string): Promise<Outcome> {
  await requireAdmin();
  try {
    assertDocId(id);
    await discardDraft(id, SEO_TYPE);
    const data = await getSeo(id);
    return { ok: true, values: data ? data.form : null };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function deleteSeo(id: string): Promise<Outcome> {
  await requireAdmin();
  try {
    assertDocId(id);
    await deleteDocument(id, SEO_TYPE);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}
