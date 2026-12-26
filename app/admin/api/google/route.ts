import { NextResponse, type NextRequest } from 'next/server';

import {
  encodeGoogleFlow,
  GOOGLE_FLOW_COOKIE,
  GOOGLE_FLOW_PATH,
  GOOGLE_FLOW_TTL_SECONDS,
  googleAuthUrl,
  googleLoginHref,
  loginOrigin,
  newGoogleFlow,
} from '@/lib/admin/googleLogin';
import { getSiteUrl } from '@/lib/siteUrl';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Starts "Google ile giriş": remembers this attempt in a cookie and goes to Google's account list. */
export async function GET(request: NextRequest) {
  const flow = newGoogleFlow(request.nextUrl.searchParams.get('next'));
  const origin = loginOrigin(request.headers.get('host'));
  // Google only returns to registered addresses: from any other host, continue on the main site.
  if (!origin) return NextResponse.redirect(new URL(googleLoginHref(flow.next), getSiteUrl()));

  const url = googleAuthUrl(flow, origin);
  if (!url) return NextResponse.redirect(`${origin}/admin/login?google=hata&next=${encodeURIComponent(flow.next)}`);
  const res = NextResponse.redirect(url);
  res.cookies.set(GOOGLE_FLOW_COOKIE, encodeGoogleFlow(flow), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    // Lax, not Strict: it has to come along when Google sends the browser back.
    sameSite: 'lax',
    path: GOOGLE_FLOW_PATH,
    maxAge: GOOGLE_FLOW_TTL_SECONDS,
  });
  return res;
}
