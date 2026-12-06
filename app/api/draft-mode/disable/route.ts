import { draftMode } from 'next/headers';
import { NextResponse } from 'next/server';

import { PANEL_PREVIEW_COOKIE } from '@/lib/admin/session';

/** Same-site relative paths only: "/x" yes; "//evil", "/\evil", absolute URLs and control characters fall back to "/". */
function safeRedirect(raw: string | null): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//')) return '/';
  if (/[\\\s\u0000-\u001F\u007F]/.test(raw)) return '/';
  return raw;
}

export async function GET(request: Request) {
  (await draftMode()).disable();
  const url = new URL(request.url);
  const target = new URL(safeRedirect(url.searchParams.get('redirect')), url.origin);
  // Belt and braces: never leave this origin.
  const res = NextResponse.redirect(target.origin === url.origin ? target : new URL('/', url.origin));
  res.cookies.delete({ name: PANEL_PREVIEW_COOKIE, path: '/' });
  return res;
}
