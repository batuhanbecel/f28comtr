import { createOgImage } from '@/lib/createOgImage';
import { composeCover } from '@/lib/transfer/cover';
import { thumbnail } from '@/lib/transfer/drive';
import { resolveTransfer } from '@/lib/transfer/store';

/**
 * Link preview for WhatsApp, Slack and mail: up to four of the transfer's pictures.
 * Not under /api, which robots.txt closes to the services that read previews.
 * A transfer with a password, one still uploading or one without pictures gets the logo.
 */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_PICTURES = 4;
/** Some files have no picture, so a few more are asked for. */
const MAX_TRIED = 8;

export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const doc = await resolveTransfer(token);
  if (doc && !doc.passwordHash) {
    const found = await Promise.all(
      doc.files.slice(0, MAX_TRIED).map(async ({ driveId }) => {
        try {
          const res = driveId ? await thumbnail(driveId, 1200) : null;
          return res ? Buffer.from(await res.arrayBuffer()) : null;
        } catch {
          return null;
        }
      }),
    );
    const pictures = found.filter((p) => p !== null).slice(0, MAX_PICTURES);
    const image = pictures.length > 0 ? await composeCover(pictures).catch(() => null) : null;
    if (image) {
      return new Response(new Uint8Array(image), {
        headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=3600', 'X-Robots-Tag': 'noindex, nofollow' },
      });
    }
  }
  const card = createOgImage({ alt: 'f/2.8 Transfer', title: 'f/2.8 Transfer' });
  card.headers.set('Cache-Control', 'private, no-store');
  card.headers.set('X-Robots-Tag', 'noindex, nofollow');
  return card;
}
