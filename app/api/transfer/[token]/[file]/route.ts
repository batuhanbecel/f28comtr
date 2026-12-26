import { cookies } from 'next/headers';
import { after } from 'next/server';

import { driveDownloadUrl, driveFolderUrl } from '@/lib/transfer/drive';
import { isTransferToken } from '@/lib/transfer/shared';
import { countDownload, isUnlocked, resolveTransfer, unlockCookieName } from '@/lib/transfer/store';

/**
 * Download gate: checks the link, its expiry and password, counts, then
 * redirects to Google so the bytes never pass through Vercel.
 * `file` is a file key, or "folder" for the whole Drive folder.
 */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const HEADERS = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer' };

export async function GET(_request: Request, { params }: { params: Promise<{ token: string; file: string }> }) {
  const { token, file } = await params;
  const doc = await resolveTransfer(token);
  // Expired or still locked: the transfer page explains it and shows the password form.
  if (!doc || !isUnlocked(doc, (await cookies()).get(unlockCookieName(doc))?.value)) {
    if (!isTransferToken(token)) return new Response('Not found', { status: 404, headers: HEADERS });
    return new Response(null, { status: 302, headers: { ...HEADERS, Location: `/transfer/${token}` } });
  }
  const driveId = doc.files.find((f) => f._key === file)?.driveId;
  const location = file === 'folder' ? driveFolderUrl(doc.folderId) : driveId ? driveDownloadUrl(driveId) : null;
  if (!location) return new Response('Not found', { status: 404, headers: HEADERS });
  after(() => countDownload(doc._id).catch((e) => console.error('[transfer] count failed', e instanceof Error ? e.message : 'unknown')));
  return new Response(null, { status: 302, headers: { ...HEADERS, Location: location } });
}
