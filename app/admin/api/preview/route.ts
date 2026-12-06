import { draftMode } from 'next/headers';
import { NextResponse, type NextRequest } from 'next/server';

import { isAdminRequest } from '@/lib/admin/auth';
import { adminClient } from '@/lib/admin/client';
import { isContentDocId, toDraftId } from '@/lib/admin/docs';
import { can } from '@/lib/admin/permissions';
import { isPreviewDocType, resolvePreviewPath, safePreviewPath } from '@/lib/admin/preview.shared';
import { ADMIN_COOKIE, createPanelPreviewMarker, PANEL_PREVIEW_COOKIE, PANEL_PREVIEW_TTL_SECONDS } from '@/lib/admin/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const HEADERS = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' };

function text(body: string, status: number) {
  return new NextResponse(body, { status, headers: { ...HEADERS, 'Content-Type': 'text/plain; charset=utf-8' } });
}

function go(request: NextRequest, path: string) {
  const res = NextResponse.redirect(new URL(path, request.url), 307);
  for (const [k, v] of Object.entries(HEADERS)) res.headers.set(k, v);
  return res;
}

/**
 * "Önizle" from the panel: turns on Next draft mode for this browser (the
 * public pages then read drafts, see lib/sanity.client.ts) and redirects to
 * the document's public page.
 *   ?id=<publishedId>&type=<type>  → public path from the current draft slug
 *   ?path=/relative/path           → same-site relative paths only
 * Leaving draft mode: the "Draft mode — Exit" link on the site
 * (/api/draft-mode/disable), logging out, or the session ending — the
 * PANEL_PREVIEW_COOKIE marker ties this draft mode to the current session and
 * proxy.ts drops draft mode once it no longer matches (lib/admin/session.ts).
 * Sanity Presentation keeps using /api/draft-mode/enable (no marker).
 */
export async function GET(request: NextRequest) {
  const user = await isAdminRequest();
  if (!user) return go(request, '/admin/login');
  if (user.mustChangePassword) return go(request, '/admin/profile?zorunlu=1');
  if (!can(user.role, 'content.edit')) return text('Bu işlem için yetkiniz yok.', 403);

  const params = request.nextUrl.searchParams;
  const id = params.get('id');
  const type = params.get('type');
  let target: string | null;
  if (id !== null || type !== null) {
    if (!isContentDocId(id) || !isPreviewDocType(type)) return text('Geçersiz önizleme isteği.', 400);
    let rows: { _id: string; _type: string; slug?: string | null }[];
    try {
      rows = await adminClient().fetch(`*[_id in [$id, $draftId]]{_id, _type, "slug": slug.current}`, {
        id,
        draftId: toDraftId(id),
      });
    } catch (err) {
      console.error('[admin/preview]', err instanceof Error ? err.message : 'unknown');
      return text('Önizleme açılamadı, tekrar deneyin.', 502);
    }
    target = resolvePreviewPath(rows ?? [], id, type);
  } else {
    target = safePreviewPath(params.get('path'));
  }
  if (!target) return text('Geçersiz önizleme adresi.', 400);

  const marker = await createPanelPreviewMarker(request.cookies.get(ADMIN_COOKIE)?.value ?? '');
  if (!marker) return text('Önizleme açılamadı, tekrar deneyin.', 502);
  (await draftMode()).enable();
  const res = go(request, target);
  res.cookies.set(PANEL_PREVIEW_COOKIE, marker, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: PANEL_PREVIEW_TTL_SECONDS,
  });
  return res;
}
