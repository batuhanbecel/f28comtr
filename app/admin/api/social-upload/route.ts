import { handleUpload, type HandleUploadBody } from '@vercel/blob/client';
import { NextResponse, type NextRequest } from 'next/server';

import { PASSWORD_PENDING_MESSAGE, isAdminRequest } from '@/lib/admin/auth';
import { can } from '@/lib/admin/permissions';
import { VIDEO_MAX_BYTES, VIDEO_MIME_TYPES, VIDEO_PATH_PREFIX } from '@/lib/admin/social.shared';
import { isBlobConfigured } from '@/lib/admin/socialBlob';

/**
 * Client-token route for Instagram video uploads. The browser sends the file
 * straight to Vercel Blob (no 4.5 MB function body limit); this route only
 * hands out a short-lived token for one `instagram/…` path after checking the
 * admin session, the capability and the origin. No completion callback is
 * registered, so Vercel never calls back into this route.
 */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const PATH_RE = /^instagram\/[A-Za-z0-9._-]{1,120}\.(mp4|mov)$/i;

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
}

function sameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  const host = (request.headers.get('x-forwarded-host') ?? request.headers.get('host'))?.split(',')[0]?.trim();
  try {
    return Boolean(host) && new URL(origin).host === host;
  } catch {
    return false;
  }
}

export async function POST(request: NextRequest) {
  const user = await isAdminRequest();
  if (!user) return json({ error: 'Oturum gerekli.' }, 401);
  if (user.mustChangePassword) return json({ error: PASSWORD_PENDING_MESSAGE }, 403);
  if (!can(user.role, 'social.edit')) return json({ error: 'Yetkiniz yok.' }, 403);
  if (!sameOrigin(request)) return json({ error: 'Geçersiz kaynak.' }, 403);
  if (!isBlobConfigured()) {
    return json({ error: 'Video deposu bağlı değil: Vercel → Storage → Blob ile bir depo oluşturup projeye bağlayın.' }, 503);
  }

  let body: HandleUploadBody;
  try {
    body = (await request.json()) as HandleUploadBody;
  } catch {
    return json({ error: 'İstek okunamadı.' }, 400);
  }
  if (body?.type !== 'blob.generate-client-token') return json({ error: 'Desteklenmeyen istek.' }, 400);

  try {
    const result = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        if (!pathname.startsWith(VIDEO_PATH_PREFIX) || !PATH_RE.test(pathname)) throw new Error('Geçersiz dosya adı.');
        return {
          allowedContentTypes: [...VIDEO_MIME_TYPES],
          maximumSizeInBytes: VIDEO_MAX_BYTES,
          addRandomSuffix: true,
          validUntil: Date.now() + 60 * 60_000,
          // Safety net only: videos are deleted after publishing and swept by the cron.
          ttlDays: 400,
        };
      },
    });
    return json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Yükleme başlatılamadı.';
    return json({ error: message.slice(0, 200) }, 400);
  }
}
