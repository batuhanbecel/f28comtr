import { cookies } from 'next/headers';
import { after } from 'next/server';

import { getAdminUser } from '@/lib/admin/auth';
import { driveDownloadUrl, driveFolderUrl, drivePreviewUrl, thumbnail } from '@/lib/transfer/drive';
import { isTransferToken } from '@/lib/transfer/shared';
import { countUse, isTransferTeam, isUnlocked, resolveTransfer, unlockCookieName } from '@/lib/transfer/store';

/**
 * Download gate: checks the link, its expiry and password, counts, then
 * redirects to Google so the bytes never pass through Vercel.
 * `file` is a file key, or "folder" for the whole Drive folder.
 * `?view=thumb|large` answers with Google's picture of the file instead, `?view=embed` with its viewer.
 */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const HEADERS = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer' };

export async function GET(request: Request, { params }: { params: Promise<{ token: string; file: string }> }) {
  const { token, file } = await params;
  const doc = await resolveTransfer(token);
  const view = new URL(request.url).searchParams.get('view');
  const team = doc ? isTransferTeam(doc, await getAdminUser()) : false;
  // Expired or still locked: the transfer page explains it and shows the password form.
  if (!doc || !(team || isUnlocked(doc, (await cookies()).get(unlockCookieName(doc))?.value))) {
    if (view) return new Response('Not found', { status: 404, headers: HEADERS });
    if (!isTransferToken(token)) return new Response('Not found', { status: 404, headers: HEADERS });
    return new Response(null, { status: 302, headers: { ...HEADERS, Location: `/transfer/${token}` } });
  }
  const driveId = doc.files.find((f) => f._key === file)?.driveId;
  if (view) {
    if (!driveId) return new Response('Not found', { status: 404, headers: HEADERS });
    if (view === 'embed') return new Response(null, { status: 302, headers: { ...HEADERS, Location: drivePreviewUrl(driveId) } });
    const image = await thumbnail(driveId, view === 'large' ? 2000 : 800).catch(() => null);
    if (!image) return new Response('No preview', { status: 404, headers: HEADERS });
    return new Response(image.body, {
      headers: { ...HEADERS, 'Content-Type': image.headers.get('content-type') ?? 'image/jpeg', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=3600' },
    });
  }
  const location = file === 'folder' ? driveFolderUrl(doc.folderId) : driveId ? driveDownloadUrl(driveId) : null;
  if (!location) return new Response('Not found', { status: 404, headers: HEADERS });
  if (!team) after(() => countUse(doc._id, 'downloads').catch((e) => console.error('[transfer] count failed', e instanceof Error ? e.message : 'unknown')));
  return new Response(null, { status: 302, headers: { ...HEADERS, Location: location } });
}
