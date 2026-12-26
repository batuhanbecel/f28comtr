import { NextResponse, type NextRequest } from 'next/server';

import {
  decodeGoogleFlow,
  finishGoogleLogin,
  GOOGLE_FLOW_COOKIE,
  GOOGLE_FLOW_PATH,
  loginOrigin,
  sameState,
  type GoogleLoginError,
} from '@/lib/admin/googleLogin';
import { getSiteUrl } from '@/lib/siteUrl';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * The session cookie is SameSite=Strict, and a redirect from here would still
 * count as coming from Google: the browser would hold the cookie back and the
 * next page would look signed out. A page of our own that moves on does not.
 */
function moveOn(path: string): NextResponse {
  const to = escapeHtml(path);
  return new NextResponse(
    `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="dark light"><title>Giriş yapılıyor…</title><meta http-equiv="refresh" content="0;url=${to}"></head><body><a href="${to}">Devam et</a></body></html>`,
    { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Referrer-Policy': 'no-referrer' } },
  );
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const origin = loginOrigin(request.headers.get('host'));
  const flow = decodeGoogleFlow(request.cookies.get(GOOGLE_FLOW_COOKIE)?.value);
  const code = params.get('code');

  const fail = (error: GoogleLoginError) =>
    NextResponse.redirect(`${origin ?? getSiteUrl()}/admin/login?google=${error}&next=${encodeURIComponent(flow?.next ?? '/admin')}`);

  let res: NextResponse;
  if (!origin || !flow || !sameState(params.get('state'), flow) || !code || code.length > 2048) {
    // Includes "cancel" on Google's page and an attempt older than ten minutes.
    res = fail('sure');
  } else {
    const result = await finishGoogleLogin(code, flow, origin);
    res = 'error' in result ? fail(result.error) : moveOn(result.to);
  }
  res.cookies.set(GOOGLE_FLOW_COOKIE, '', { httpOnly: true, path: GOOGLE_FLOW_PATH, maxAge: 0 });
  return res;
}
