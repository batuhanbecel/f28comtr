'use server';

import type { ArtistForm } from '@/lib/admin/artist.shared';
import { ARTIST_TYPE, artistExists, artistPublishProblems, getArtist, newArtistRank, sanitizeArtistFields } from '@/lib/admin/artistsAdmin';
import { assertCan, requireAdmin } from '@/lib/admin/auth';
import { assertDocId, discardDraft, patchLive, publishDocument, saveDraftFields, unpublishDocument } from '@/lib/admin/docs';
import { trashDocument } from '@/lib/admin/trashCore';
import { message, ORDER_RANK_RE } from '@/lib/admin/sanitize';
import type { SaveResult } from '@/lib/admin/types';

interface Outcome {
  ok: boolean;
  error?: string;
}

/** Autosave: field-level patch of the draft. A brand-new artist also gets its rank. */
export async function saveArtistDraft(id: string, fields: Partial<ArtistForm>): Promise<SaveResult> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'content.edit');
    assertDocId(id);
    const clean = sanitizeArtistFields(fields);
    if (!(await artistExists(id))) clean.orderRank = await newArtistRank();
    if (Object.keys(clean).length === 0) return { ok: true, savedAt: new Date().toISOString() };
    const { savedAt } = await saveDraftFields(id, ARTIST_TYPE, clean);
    return { ok: true, savedAt };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function publishArtist(id: string): Promise<Outcome> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'content.publish');
    assertDocId(id);
    const problems = await artistPublishProblems(id);
    if (problems.length) return { ok: false, error: problems.join(' ') };
    await publishDocument(id, ARTIST_TYPE, user);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function discardArtistDraft(id: string): Promise<Outcome & { values?: ArtistForm | null }> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'content.edit');
    assertDocId(id);
    await discardDraft(id, ARTIST_TYPE);
    const data = await getArtist(id);
    return { ok: true, values: data ? data.form : null };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

/** Moves the document to the trash (restorable for 30 days). Export name kept for compatibility. */
export async function deleteArtist(id: string): Promise<Outcome> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'content.trash');
    assertDocId(id);
    await trashDocument(id, ARTIST_TYPE, user);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function setArtistOrder(id: string, rank: string): Promise<Outcome> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'content.reorder');
    assertDocId(id);
    if (typeof rank !== 'string' || !ORDER_RANK_RE.test(rank)) return { ok: false, error: 'Geçersiz sıra değeri.' };
    await patchLive(id, ARTIST_TYPE, { orderRank: rank });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

/** Take the artist offline; it stays as a draft (refused while published works reference it). */
export async function unpublishArtist(id: string): Promise<Outcome> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'content.unpublish');
    assertDocId(id);
    await unpublishDocument(id, ARTIST_TYPE, user);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}
