'use server';

import { assertCan, requireAdmin } from '@/lib/admin/auth';
import { createShareLink, listShareLinks, revokeShareLink } from '@/lib/admin/share';
import { clampShareDays, type ShareLinkPublic } from '@/lib/admin/share.shared';

/** Server actions behind app/admin/_ui/ShareLinkButton.tsx (capability `preview.share`). */

const message = (e: unknown) => (e instanceof Error ? e.message : 'Beklenmeyen hata.');

function cleanRef(input: unknown): { id: string; type: string } {
  const r = input as Record<string, unknown> | null;
  if (!r || typeof r.id !== 'string' || typeof r.type !== 'string' || r.id.length > 128 || r.type.length > 64) {
    throw new Error('Geçersiz belge.');
  }
  return { id: r.id, type: r.type };
}

export async function listShareLinksAction(
  docRef: { id: string; type: string },
): Promise<{ ok: true; links: ShareLinkPublic[] } | { ok: false; error: string }> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'preview.share');
    const ref = cleanRef(docRef);
    return { ok: true, links: await listShareLinks(ref.id) };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

/** Creates a link; the full URL path (with the token) is returned only here, once. */
export async function createShareLinkAction(
  docRef: { id: string; type: string },
  days: number,
): Promise<{ ok: true; link: ShareLinkPublic; path: string } | { ok: false; error: string }> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'preview.share');
    const ref = cleanRef(docRef);
    const { link, path } = await createShareLink(ref, clampShareDays(days), user);
    return { ok: true, link, path };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function revokeShareLinkAction(shareId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'preview.share');
    if (typeof shareId !== 'string') throw new Error('Geçersiz bağlantı kimliği');
    await revokeShareLink(shareId, user);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}
