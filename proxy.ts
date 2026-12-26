import { NextResponse } from 'next/server';
import type { NextFetchEvent, NextRequest } from 'next/server';
import { LANG_COOKIE, PREFS_COOKIE_MAX_AGE, THEME_COOKIE, langFromAcceptLanguage } from '@/lib/prefs';
import {
  ADMIN_COOKIE,
  DRAFT_MODE_COOKIE,
  PANEL_PREVIEW_COOKIE,
  safeAdminNext,
  verifyPanelPreviewMarker,
  verifySessionToken,
} from '@/lib/admin/session';
import { findRedirect } from '@/lib/redirects';
import { isRedirectablePath } from '@/lib/redirects.shared';
import { getSiteUrl } from '@/lib/siteUrl';
import { TRANSFER_SURFACE_HEADER, transferRoute } from '@/lib/transfer/shared';

const TRAILING_BACKSLASH = /(?:%5C|\\)+$/i;

/** Admin pages reachable without a session: sign-in (incl. Google and the two-factor step) and the password reset flow. */
const PUBLIC_ADMIN_PATHS = new Set([
  '/admin/login',
  '/admin/forgot',
  '/admin/reset',
  '/admin/api/google',
  '/admin/api/google/callback',
]);

/**
 * /admin gate. First line of defence only — every admin page loader, server
 * action and route handler re-checks the session (lib/admin/auth.ts).
 */
async function adminGate(request: NextRequest): Promise<NextResponse> {
  const { pathname, search } = request.nextUrl;
  const isLogin = PUBLIC_ADMIN_PATHS.has(pathname);
  let response: NextResponse;
  if (isLogin || (await verifySessionToken(request.cookies.get(ADMIN_COOKIE)?.value))) {
    // Signature-only here; requireAdmin() re-checks the user in the database.
    // x-admin-path lets the panel layout send a temporary-password user to /admin/profile.
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set('x-admin-path', pathname);
    response = NextResponse.next({ request: { headers: requestHeaders } });
  } else if (pathname.startsWith('/admin/api/')) {
    response = NextResponse.json({ error: 'Oturum gerekli' }, { status: 401 });
  } else {
    const login = request.nextUrl.clone();
    login.pathname = '/admin/login';
    login.search = '';
    const next = safeAdminNext(`${pathname}${search}`);
    if (next !== '/admin') login.searchParams.set('next', next);
    response = NextResponse.redirect(login);
  }
  response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}

/**
 * Draft mode opened by the panel's "Önizle" carries a marker bound to the
 * session it was opened with (lib/admin/session.ts). Once the marker no longer
 * matches a valid session — logout, expiry, another login, a changed owner
 * password — draft mode goes. Draft mode without a marker (Sanity
 * Presentation via /api/draft-mode/enable) is left alone.
 */
async function panelPreviewEnded(request: NextRequest): Promise<boolean> {
  const marker = request.cookies.get(PANEL_PREVIEW_COOKIE)?.value;
  if (!marker) return false;
  return !(await verifyPanelPreviewMarker(marker, request.cookies.get(ADMIN_COOKIE)?.value));
}

/** Same attributes Next uses in draftMode().disable(), so the browser drops the cookie. */
function clearPanelPreview(response: NextResponse): void {
  const dev = process.env.NODE_ENV === 'development';
  response.cookies.set({
    name: DRAFT_MODE_COOKIE,
    value: '',
    httpOnly: true,
    sameSite: dev ? 'lax' : 'none',
    secure: !dev,
    path: '/',
    expires: new Date(0),
  });
  response.cookies.set({ name: PANEL_PREVIEW_COOKIE, value: '', httpOnly: true, sameSite: 'lax', path: '/', expires: new Date(0) });
}

export async function proxy(request: NextRequest, event?: NextFetchEvent) {
  const { pathname, searchParams } = request.nextUrl;

  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    return adminGate(request);
  }

  // A link with a stray trailing backslash ("/ai-powered/portfolio\") arrives
  // as "%5C" and crashed with a 500 on Vercel — send it to the page meant.
  if (TRAILING_BACKSLASH.test(pathname)) {
    const clean = request.nextUrl.clone();
    clean.pathname = pathname.replace(TRAILING_BACKSLASH, '') || '/';
    return NextResponse.redirect(clean, 308);
  }

  // transfer.f28.com.tr: "/" and "/<token>" are transfer pages, the rest lives on the main site.
  const transfer = transferRoute(request.headers.get('host'), pathname);
  if (transfer.kind === 'away') return NextResponse.redirect(new URL(pathname, getSiteUrl()), 307);

  // Editor-managed redirects (/admin/redirects): GET/HEAD page requests only.
  // Cached for 60 s and fail-open — any problem just serves the page as usual.
  if (transfer.kind === 'none' && (request.method === 'GET' || request.method === 'HEAD') && isRedirectablePath(pathname)) {
    const hit = await findRedirect(pathname, request.nextUrl.search, request.nextUrl.origin, {
      waitUntil: event ? (promise) => event.waitUntil(promise) : undefined,
    });
    if (hit) {
      const res = NextResponse.redirect(hit.location, hit.status);
      // Browsers keep a 308 forever without a lifetime: bound it so a mistaken rule can be undone.
      res.headers.set('Cache-Control', hit.status === 308 ? 'private, max-age=3600' : 'private, no-cache');
      return res;
    }
  }

  const endPreview = await panelPreviewEnded(request);
  if (endPreview) {
    // Also off for this very request: the page renders without draft mode.
    request.cookies.delete(DRAFT_MODE_COOKIE);
    request.cookies.delete(PANEL_PREVIEW_COOKIE);
  }
  const passThrough = () => {
    if (transfer.kind === 'page') {
      const headers = new Headers(request.headers);
      headers.set(TRANSFER_SURFACE_HEADER, '1');
      const target = request.nextUrl.clone();
      target.pathname = transfer.path;
      const res = transfer.path === pathname ? NextResponse.next({ request: { headers } }) : NextResponse.rewrite(target, { request: { headers } });
      res.headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
      // The path is a secret: never sent to Google or anywhere else. (`no-referrer` would also blank the Origin of form posts.)
      res.headers.set('Referrer-Policy', 'same-origin');
      return res;
    }
    return endPreview ? NextResponse.next({ request: { headers: request.headers } }) : NextResponse.next();
  };

  const langParam = searchParams.get('lang');
  const langFromQuery = langParam === 'en' || langParam === 'tr' ? langParam : null;

  let response: NextResponse;

  if (langFromQuery) {
    const clean = request.nextUrl.clone();
    clean.searchParams.delete('lang');
    response = NextResponse.redirect(clean);
    response.cookies.set(LANG_COOKIE, langFromQuery, {
      path: '/',
      maxAge: PREFS_COOKIE_MAX_AGE,
      sameSite: 'lax',
    });
  } else {
    response = passThrough();
    if (!request.cookies.get(LANG_COOKIE)) {
      const lang = langFromAcceptLanguage(request.headers.get('accept-language'));
      response.cookies.set(LANG_COOKIE, lang, {
        path: '/',
        maxAge: PREFS_COOKIE_MAX_AGE,
        sameSite: 'lax',
      });
    }
  }

  if (!request.cookies.get(THEME_COOKIE)) {
    response.cookies.set(THEME_COOKIE, 'dark', {
      path: '/',
      maxAge: PREFS_COOKIE_MAX_AGE,
      sameSite: 'lax',
    });
  }
  if (endPreview) clearPanelPreview(response);

  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico|json|js|css|woff2?)$).*)'],
};
