'use server';

import { assertCan, requireAdmin } from '@/lib/admin/auth';
import { discardDraftExcept, publishFields, saveDraftFields } from '@/lib/admin/docs';
import { getPageDoc, sanitizePageFields } from '@/lib/admin/pageFields';
import { pickerFieldsFor } from '@/lib/admin/selectedWorks.shared';
import type { SaveResult } from '@/lib/admin/types';

import { getSingleton } from './data';

interface Outcome {
  ok: boolean;
  error?: string;
  values?: Record<string, unknown> | null;
}

const message = (e: unknown) => (e instanceof Error ? e.message : 'Beklenmeyen hata.');

/** Fields of this singleton owned by the "Seçili İşler" pickers — they publish and discard separately. */
const pickerFields = pickerFieldsFor;

/** Autosave: field-level patch of the draft (only the keys the editor sends). */
export async function savePageCopyDraft(type: string, fields: Record<string, unknown>): Promise<SaveResult> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'pages.edit');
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

/** Publishes the page copy only; picker fields edited in /admin/selected-works stay as they are. */
export async function publishPageCopy(type: string): Promise<Outcome> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'pages.edit');
    if (!getPageDoc(type)) return { ok: false, error: 'Bilinmeyen sayfa.' };
    await publishFields(type, type, { except: pickerFields(type) }, user);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

/**
 * Drop the page-copy changes; returns the published values (null when nothing
 * is left). Unpublished Seçili İşler picks in the same singleton draft stay.
 */
export async function discardPageCopyDraft(type: string): Promise<Outcome> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'pages.edit');
    const config = getPageDoc(type);
    if (!config) return { ok: false, error: 'Bilinmeyen sayfa.' };
    await discardDraftExcept(type, type, pickerFields(type));
    const data = await getSingleton(type, config.fields);
    return { ok: true, values: data.exists ? data.form : null };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}
