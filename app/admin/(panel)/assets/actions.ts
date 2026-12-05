'use server';

import { assertCan, requireAdmin } from '@/lib/admin/auth';
import { discardDraft, publishDocument, saveDraftFields } from '@/lib/admin/docs';
import { sanitizePageFields, SITE_ASSETS_FIELDS, SITE_ASSETS_TYPE } from '@/lib/admin/pageFields';
import type { SaveResult } from '@/lib/admin/types';

import { getSingleton } from '../pages/data';

interface Outcome {
  ok: boolean;
  error?: string;
  values?: Record<string, unknown> | null;
}

const message = (e: unknown) => (e instanceof Error ? e.message : 'Beklenmeyen hata.');

/** Autosave: field-level patch of the draft (landingImages / logos, whichever changed). */
export async function saveAssetsDraft(fields: Record<string, unknown>): Promise<SaveResult> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'assets.edit');
    const clean = sanitizePageFields(SITE_ASSETS_FIELDS, fields);
    if (Object.keys(clean).length === 0) return { ok: true, savedAt: new Date().toISOString() };
    const { savedAt } = await saveDraftFields(SITE_ASSETS_TYPE, SITE_ASSETS_TYPE, clean);
    return { ok: true, savedAt };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function publishAssets(): Promise<Outcome> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'assets.edit');
    await publishDocument(SITE_ASSETS_TYPE, SITE_ASSETS_TYPE, user);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function discardAssetsDraft(): Promise<Outcome> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'assets.edit');
    await discardDraft(SITE_ASSETS_TYPE, SITE_ASSETS_TYPE, { allowUnpublished: true });
    const data = await getSingleton(SITE_ASSETS_TYPE, SITE_ASSETS_FIELDS);
    return { ok: true, values: data.exists ? data.form : null };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}
