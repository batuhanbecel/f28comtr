import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { LANG_COOKIE, PREFS_COOKIE_MAX_AGE, THEME_COOKIE, langFromAcceptLanguage } from '@/lib/prefs';
import { ADMIN_COOKIE, safeAdminNext, verifySessionToken } from '@/lib/admin/session';

const TRAILING_BACKSLASH = /(?:%5C|\\)+$/i;

/** Admin pages reachable without a session: sign-in (incl. the two-factor step) and the password reset flow. */
const PUBLIC_ADMIN_PATHS = new Set(['/admin/login', '/admin/forgot', '/admin/reset']);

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

export async function proxy(request: NextRequest) {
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
    response = NextResponse.next();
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

  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico|json|js|css|woff2?)$).*)'],
};
