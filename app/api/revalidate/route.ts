import { revalidatePath } from 'next/cache';
import { type NextRequest, NextResponse } from 'next/server';
import { parseBody } from 'next-sanity/webhook';
import { pathsForDocument } from '@/lib/revalidatePaths';

/**
 * Sanity webhook → Next.js ISR revalidation.
 *
 * Sanity dashboard'da kurulur (Settings → API → Webhooks):
 *   URL:     https://<site>/api/revalidate
 *   Secret:  SANITY_REVALIDATE_SECRET ile aynı değer
 *   Trigger: Create / Update / Delete
 *   Filter:  _type in ["photographer", "productionProject", "aiWork", "aiPoweredCollection", "aiPortfolioItem",
 *                       "siteAssets", "homeV2PageCopy", "productionPageCopy",
 *                       "aiPoweredPageCopy", "contactPageCopy", "aboutPageCopy", "seoOverride"]
 *   (aboutPageCopy added in admin round 2 — update the filter in sanity.io/manage too.)
 *   Projection: { _type, "slug": slug.current, "pageKey": pageKey }
 */

interface WebhookPayload {
  _type?: string;
  slug?: string;
  pageKey?: string;
}

export async function POST(req: NextRequest) {
  const secret = process.env.SANITY_REVALIDATE_SECRET;
  if (!secret) {
    return NextResponse.json(
      { message: 'SANITY_REVALIDATE_SECRET is not configured' },
      { status: 500 },
    );
  }

  let body: WebhookPayload;
  let isValid: boolean;
  try {
    const parsed = await parseBody<WebhookPayload>(req, secret);
    if (!parsed.isValidSignature) {
      return NextResponse.json({ message: 'Invalid signature' }, { status: 401 });
    }
    body = parsed.body ?? {};
    isValid = true;
  } catch (e) {
    return NextResponse.json(
      { message: `Parse error: ${(e as Error).message}` },
      { status: 400 },
    );
  }

  if (!isValid || !body._type) {
    return NextResponse.json({ message: 'Missing _type in payload' }, { status: 400 });
  }

  const paths = pathsForDocument({ _type: body._type, slug: body.slug, pageKey: body.pageKey });
  for (const p of paths) {
    // Dynamic routes (e.g. "/ai-powered/works/[slug]") must be revalidated with
    // the 'page' type so Next matches every generated page under that segment.
    if (p.includes('[')) revalidatePath(p, 'page');
    else revalidatePath(p);
  }

  return NextResponse.json({
    revalidated: true,
    type: body._type,
    paths,
    now: Date.now(),
  });
}
