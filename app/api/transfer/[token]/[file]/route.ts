import { cookies } from 'next/headers';
import { after } from 'next/server';

import { getAdminUser } from '@/lib/admin/auth';
import { driveDownloadUrl, drivePreviewUrl, readPart } from '@/lib/transfer/drive';
import { filePicture } from '@/lib/transfer/picture';
import { isTransferToken, zipPartRange } from '@/lib/transfer/shared';
import { countUse, isTransferTeam, isUnlocked, resolveTransfer, unlockCookieName } from '@/lib/transfer/store';

/**
 * Download gate: checks the link, its expiry and password, counts, then
 * redirects to Google so the bytes do not pass through Vercel.
 * Exception: `?part=first|next` with a Range is a piece of the browser-made zip (zipDownload.ts), read through the Drive API.
 * `file` is a file key. The Drive folder itself is never handed out: clients should not land in Google Drive.
 * `?view=thumb|large` answers with a picture of the file instead (picture.ts), `?view=embed` with its viewer.
 */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const HEADERS = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer' };

export async function GET(request: Request, { params }: { params: Promise<{ token: string; file: string }> }) {
  const { token, file } = await params;
  const doc = await resolveTransfer(token);
  const query = new URL(request.url).searchParams;
  const view = query.get('view');
  const team = doc ? isTransferTeam(doc, await getAdminUser()) : false;
  // Expired or still locked: the transfer page explains it and shows the password form.
  if (!doc || !(team || isUnlocked(doc, (await cookies()).get(unlockCookieName(doc))?.value))) {
    if (view) return new Response('Not found', { status: 404, headers: HEADERS });
    if (!isTransferToken(token)) return new Response('Not found', { status: 404, headers: HEADERS });
    return new Response(null, { status: 302, headers: { ...HEADERS, Location: `/transfer/${token}` } });
  }
  const entry = doc.files.find((f) => f._key === file);
  const driveId = entry?.driveId;
  if (view) {
    if (!driveId) return new Response('Not found', { status: 404, headers: HEADERS });
    if (view === 'embed') return new Response(null, { status: 302, headers: { ...HEADERS, Location: drivePreviewUrl(driveId) } });
    const image = await filePicture(entry, view === 'large' ? 2000 : 800);
    if (!image) return new Response('No preview', { status: 404, headers: HEADERS });
    return new Response(new Uint8Array(image.data), {
      headers: { ...HEADERS, 'Content-Type': image.type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=3600' },
    });
  }
  if (!entry || !driveId) return new Response('Not found', { status: 404, headers: HEADERS });
  const part = query.get('part');
  const range = part ? zipPartRange(request.headers.get('range'), entry.size) : null;
  if (part && !range) return new Response('Bad range', { status: 416, headers: HEADERS });
  // A zip counts once, with its first part.
  if (!team && part !== 'next') after(() => countUse(doc._id, 'downloads').catch((e) => console.error('[transfer] count failed', e instanceof Error ? e.message : 'unknown')));
  if (range) {
    const res = await readPart(driveId, range.from, range.to).catch((e) => {
      console.error('[transfer] zip part failed', e instanceof Error ? e.message : 'unknown');
      return null;
    });
    if (!res) return new Response('Upstream error', { status: 502, headers: HEADERS });
    return new Response(res.body, {
      status: 206,
      headers: {
        ...HEADERS,
        'Content-Type': 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff',
        'Content-Length': String(range.to - range.from + 1),
        'Content-Range': `bytes ${range.from}-${range.to}/${entry.size}`,
      },
    });
  }
  return new Response(null, { status: 302, headers: { ...HEADERS, Location: driveDownloadUrl(driveId) } });
}
