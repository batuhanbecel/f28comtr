import { NextResponse, type NextRequest } from 'next/server';

import { isAdminRequest } from '@/lib/admin/auth';
import { isContentDocId } from '@/lib/admin/docs';
import { releaseLock } from '@/lib/admin/locks';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const HEADERS = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: HEADERS });
}

/**
 * Same-origin check for a mutation: the Origin header must name this host;
 * without Origin (some beacon implementations), Sec-Fetch-Site must say
 * same-origin. The session cookie is SameSite=Strict on top of this.
 */
function sameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return request.headers.get('sec-fetch-site') === 'same-origin';
  const host = (request.headers.get('x-forwarded-host') ?? request.headers.get('host'))?.split(',')[0]?.trim();
  try {
    return Boolean(host) && new URL(origin).host === host;
  } catch {
    return false;
  }
}

/**
 * Releases the caller's edit lock when an editor closes (navigator.sendBeacon
 * on pagehide / unmount). Body: text/plain JSON {"id": "<publishedId>"}.
 * Only the holder's own lock is removed; anything else is a no-op.
 */
export async function POST(request: NextRequest) {
  const user = await isAdminRequest();
  if (!user) return json({ error: 'Oturum gerekli.' }, 401);
  if (!sameOrigin(request)) return json({ error: 'Geçersiz kaynak.' }, 403);
  if (Number(request.headers.get('content-length') ?? 0) > 2048) return json({ error: 'İstek çok büyük.' }, 413);

  let id: unknown;
  try {
    const body = JSON.parse((await request.text()).slice(0, 2048)) as { id?: unknown };
    id = body?.id;
  } catch {
    return json({ error: 'Geçersiz istek.' }, 400);
  }
  if (!isContentDocId(id)) return json({ error: 'Geçersiz belge kimliği.' }, 400);

  try {
    const released = await releaseLock(id, user);
    return json({ ok: true, released });
  } catch (err) {
    console.error('[admin/lock]', err instanceof Error ? err.message : 'unknown');
    return json({ error: 'Kilit bırakılamadı.' }, 500);
  }
}
