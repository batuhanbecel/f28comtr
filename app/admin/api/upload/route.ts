import { NextResponse, type NextRequest } from 'next/server';

import { logActivity } from '@/lib/admin/activity';
import { PASSWORD_PENDING_MESSAGE, isAdminRequest } from '@/lib/admin/auth';
import { uploadImage } from '@/lib/admin/docs';
import { can } from '@/lib/admin/permissions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Vercel Functions cap the request body at 4.5 MB; the browser shrinks files to ~4 MB before sending.
const MAX_BYTES = 4_400_000;

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
}

/** Same-origin check: the Origin header must name this host (CSRF guard on top of SameSite=Strict). */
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

/** Admin image upload → Sanity asset. Body: multipart form with one "file". */
export async function POST(request: NextRequest) {
  const user = await isAdminRequest();
  if (!user) return json({ error: 'Oturum gerekli.' }, 401);
  if (user.mustChangePassword) return json({ error: PASSWORD_PENDING_MESSAGE }, 403);
  if (!can(user.role, 'media.upload')) return json({ error: 'Yetkiniz yok.' }, 403);
  if (!sameOrigin(request)) return json({ error: 'Geçersiz kaynak.' }, 403);

  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > MAX_BYTES + 64 * 1024) return json({ error: 'Dosya 4 MB sınırını aşıyor.' }, 413);

  let file: FormDataEntryValue | null;
  try {
    file = (await request.formData()).get('file');
  } catch {
    return json({ error: 'Form okunamadı.' }, 400);
  }
  if (!(file instanceof File)) return json({ error: 'Dosya bulunamadı.' }, 400);
  if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') {
    return json({ error: 'Yalnızca görsel dosyaları yüklenebilir.' }, 415);
  }
  if (file.size > MAX_BYTES) return json({ error: 'Dosya 4 MB sınırını aşıyor.' }, 413);

  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    const name = file.name.replace(/[^\w.\- ()]+/g, '_').slice(0, 120) || 'image';
    const uploaded = await uploadImage(buffer, name, file.type);
    logActivity(user, { action: 'media_upload', targetId: uploaded.assetId, targetType: 'sanity.imageAsset', label: name });
    return json(uploaded);
  } catch (err) {
    console.error('[admin/upload]', err);
    return json({ error: 'Sanity yüklemesi başarısız.' }, 502);
  }
}
