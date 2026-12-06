'use server';

import { assertCan, requireAdmin } from '@/lib/admin/auth';
import { assertDocId } from '@/lib/admin/docs';
import { duplicateDocument } from '@/lib/admin/duplicate';
import { isDuplicateType } from '@/lib/admin/duplicate.shared';
import { heartbeatLock, lockTargetExists } from '@/lib/admin/locks';
import type { EditLock } from '@/lib/admin/locks.shared';
import { clearReview, getReview, requestReview } from '@/lib/admin/review';
import { isReviewDocType, type ReviewRequest } from '@/lib/admin/review.shared';
import { adminHrefFor, editCapabilityFor, TYPE_LABELS } from '@/lib/admin/routes';
import type { ActionResult } from '@/lib/admin/types';

/**
 * Editor-frame actions shared by every EditorLayout (edit lock heartbeat,
 * review requests, Çoğalt). Each re-checks the session and capability.
 */

const message = (e: unknown) => (e instanceof Error ? e.message : 'Beklenmeyen hata.');

/** Content types with an EditorLayout (no users, messages or media). */
function assertEditorType(type: unknown): string {
  if (typeof type !== 'string' || !(type in TYPE_LABELS) || type === 'adminUser' || type === 'adminMessage' || type.startsWith('sanity.')) {
    throw new Error('Geçersiz içerik türü');
  }
  return type;
}

export interface EditorPresence {
  /** Someone else actively editing (banner), or null. */
  holder: EditLock | null;
  held: boolean;
  /** Open review request for this document, or null. */
  review: ReviewRequest | null;
}

/**
 * Lock heartbeat + review status in one round trip. Called when the editor
 * opens, at most every 90 s while the tab is visible, and with
 * `takeover: true` from "Devral".
 */
export async function editorPresence(id: string, type: string, takeover = false): Promise<ActionResult<EditorPresence>> {
  const user = await requireAdmin();
  try {
    const t = assertEditorType(type);
    assertCan(user, editCapabilityFor(t));
    const pid = assertDocId(id);
    // The capability above was checked for `t`: the document must really be one.
    if (!(await lockTargetExists(pid, t))) throw new Error('Belge bulunamadı');
    const [lock, review] = await Promise.all([
      heartbeatLock(pid, user, { takeover: takeover === true }),
      isReviewDocType(t) ? getReview(pid) : Promise.resolve(null),
    ]);
    return { ok: true, data: { holder: lock.holder, held: lock.held, review } };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

/** "İncelemeye gönder": the author's draft waits for an editor (optional note). */
export async function requestReviewAction(id: string, type: string, note?: string): Promise<ActionResult<ReviewRequest>> {
  const user = await requireAdmin();
  try {
    if (!isReviewDocType(type)) throw new Error('Bu içerik incelemeye gönderilemez.');
    assertCan(user, editCapabilityFor(type));
    const pid = assertDocId(id);
    const request = await requestReview(pid, type, user, note);
    return { ok: true, data: request };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

/** "İncelemeyi kapat": an editor closes the request without publishing. */
export async function dismissReviewAction(id: string, type: string): Promise<ActionResult> {
  const user = await requireAdmin();
  try {
    if (!isReviewDocType(type)) throw new Error('Geçersiz içerik türü');
    assertCan(user, 'content.publish');
    if (type === 'seoOverride') assertCan(user, 'seo.edit');
    await clearReview(assertDocId(id));
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

/** "Çoğalt": new draft copy; returns its id and editor URL. */
export async function duplicateDocumentAction(id: string, type: string): Promise<ActionResult<{ id: string; href: string }>> {
  const user = await requireAdmin();
  try {
    if (!isDuplicateType(type)) throw new Error('Bu içerik çoğaltılamaz.');
    assertCan(user, 'content.create');
    const editCap = editCapabilityFor(type);
    if (editCap !== 'content.edit') assertCan(user, editCap);
    const copy = await duplicateDocument(assertDocId(id), type, user);
    return { ok: true, data: { id: copy.id, href: adminHrefFor(type, copy.id) } };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}
