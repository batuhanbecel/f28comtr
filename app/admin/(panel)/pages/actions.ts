'use server';

import { requireAdmin } from '@/lib/admin/auth';
import { discardDraft, publishDocument, saveDraftFields } from '@/lib/admin/docs';
import { getPageDoc, sanitizePageFields } from '@/lib/admin/pageFields';
import type { SaveResult } from '@/lib/admin/types';

import { getSingleton } from './data';

interface Outcome {
  ok: boolean;
  error?: string;
  values?: Record<string, unknown> | null;
}

const message = (e: unknown) => (e instanceof Error ? e.message : 'Beklenmeyen hata.');

/** Autosave: field-level patch of the draft (only the keys the editor sends). */
export async function savePageCopyDraft(type: string, fields: Record<string, unknown>): Promise<SaveResult> {
  await requireAdmin();
  try {
    const config = getPageDoc(type);
    if (!config) return { ok: false, error: 'Bilinmeyen sayfa.' };
    const clean = sanitizePageFields(config.fields, fields);
    if (Object.keys(clean).length === 0) return { ok: true, savedAt: new Date().toISOString() };
    const { savedAt } = await saveDraftFields(type, type, clean);
    return { ok: true, savedAt };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function publishPageCopy(type: string): Promise<Outcome> {
  await requireAdmin();
  try {
    if (!getPageDoc(type)) return { ok: false, error: 'Bilinmeyen sayfa.' };
    await publishDocument(type, type);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

/** Drop the draft; returns the published values (null when nothing is left). */
export async function discardPageCopyDraft(type: string): Promise<Outcome> {
  await requireAdmin();
  try {
    const config = getPageDoc(type);
    if (!config) return { ok: false, error: 'Bilinmeyen sayfa.' };
    await discardDraft(type, type);
    const data = await getSingleton(type, config.fields);
    return { ok: true, values: data.exists ? data.form : null };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}
