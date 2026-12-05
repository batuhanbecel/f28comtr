'use server';

import type { AdminImage, SaveResult } from '@/lib/admin/types';
import type { PortfolioItem } from '@/lib/admin/aiPortfolio.shared';
import { assertCan, requireAdmin } from '@/lib/admin/auth';
import { getDocWithDraft, publishFields, saveDraftFields } from '@/lib/admin/docs';
import { can } from '@/lib/admin/permissions';
import { isPlainId, message } from '@/lib/admin/sanitize';
import { getArtistPortfolioImages, getScenePortfolio, sanitizeSelectedValue } from '@/lib/admin/selectedWorks';
import {
  isSelectedKind,
  SELECTED_KINDS,
  sceneToForm,
  worksToForm,
  type SelectedKind,
  type SelectedWorkItem,
} from '@/lib/admin/selectedWorks.shared';

interface Outcome {
  ok: boolean;
  error?: string;
}

/**
 * Autosave: only this picker's field is patched on the shared singleton draft
 * (other fields are edited elsewhere at the same time).
 */
export async function saveSelectedList(kind: SelectedKind, value: unknown): Promise<SaveResult> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'selected.manage');
    if (!isSelectedKind(kind)) throw new Error('Geçersiz liste.');
    const cfg = SELECTED_KINDS[kind];
    const clean = sanitizeSelectedValue(kind, value);
    const { savedAt } = await saveDraftFields(cfg.docId, cfg.docId, { [cfg.field]: clean.length ? clean : null });
    return { ok: true, savedAt };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

/** Publishes only this picker's field; unfinished page copy in the same singleton draft stays a draft. */
export async function publishSelectedList(kind: SelectedKind): Promise<Outcome> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'selected.manage');
    if (!isSelectedKind(kind)) throw new Error('Geçersiz liste.');
    const cfg = SELECTED_KINDS[kind];
    await publishFields(cfg.docId, cfg.docId, { only: [cfg.field] }, user);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

/** Reset this field of the draft to the published value (the rest of the shared draft is left alone). */
export async function discardSelectedList(
  kind: SelectedKind,
): Promise<Outcome & { values?: Record<string, SelectedWorkItem[] | string[]> | null }> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'selected.manage');
    if (!isSelectedKind(kind)) throw new Error('Geçersiz liste.');
    const cfg = SELECTED_KINDS[kind];
    const { published } = await getDocWithDraft<Record<string, unknown>>(cfg.docId);
    const raw = published?.[cfg.field];
    await saveDraftFields(cfg.docId, cfg.docId, { [cfg.field]: Array.isArray(raw) && raw.length ? raw : null });
    return { ok: true, values: { [cfg.field]: cfg.mode === 'scene' ? sceneToForm(raw) : worksToForm(raw) } };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

/** Portfolio images of one artist (lazy, for the picker). */
export async function loadArtistPortfolio(artistId: string): Promise<AdminImage[]> {
  const user = await requireAdmin();
  if (!can(user.role, 'selected.manage')) return [];
  if (!isPlainId(artistId)) return [];
  return getArtistPortfolioImages(artistId);
}

export async function loadScenePortfolio(): Promise<PortfolioItem[]> {
  const user = await requireAdmin();
  if (!can(user.role, 'selected.manage')) return [];
  return getScenePortfolio();
}
