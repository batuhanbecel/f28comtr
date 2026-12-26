import { sanityFetch } from '@/lib/sanity.fetch';
import { trimLogoUrl } from '@/lib/logoTrim';

export type LogoCategory = 'clients' | 'partners' | 'f28' | 'social';

const SITE_ASSETS_QUERY = `*[_id == "siteAssets"][0]{
  "landingImages": landingImages[].asset->url,
  "logos": {
    "clients": logos.clients[]{ "url": asset->url, "name": asset->originalFilename },
    "partners": logos.partners[]{ "url": asset->url, "name": asset->originalFilename },
    "f28": logos.f28[].asset->url,
    "social": logos.social[].asset->url
  }
}`;

interface LogoAsset {
  url: string | null;
  name: string | null;
}

interface SiteAssetsResponse {
  landingImages: (string | null)[] | null;
  logos: {
    clients: (LogoAsset | null)[] | null;
    partners: (LogoAsset | null)[] | null;
    f28: (string | null)[] | null;
    social: (string | null)[] | null;
  } | null;
}

function cleanUrls(v: (string | null)[] | null | undefined): string[] {
  return (v ?? []).filter((u): u is string => typeof u === 'string' && u.length > 0);
}

export async function getLandingImagesFromSanity(): Promise<string[]> {
  const data = await sanityFetch<SiteAssetsResponse | null>(SITE_ASSETS_QUERY);
  return cleanUrls(data?.landingImages);
}

export async function getLogosFromSanity(category: LogoCategory): Promise<string[]> {
  const data = await sanityFetch<SiteAssetsResponse | null>(SITE_ASSETS_QUERY);
  if (category === 'f28' || category === 'social') return cleanUrls(data?.logos?.[category]);
  // Brand walls: crop each mark to its artwork and give it a readable filename
  const assets = (data?.logos?.[category] ?? []).filter(
    (a): a is LogoAsset & { url: string } => typeof a?.url === 'string' && a.url.length > 0,
  );
  return Promise.all(assets.map((a) => trimLogoUrl(a.url, a.name)));
}

export interface TransferImage {
  src: string;
  /** Shown as the credit too. */
  alt: string;
  /** CSS object-position from the hotspot, when one is set. */
  position?: string;
}

/** Photographs behind the transfer pages, in the order set in /admin/assets. */
export async function getTransferImagesFromSanity(): Promise<TransferImage[]> {
  const rows = await sanityFetch<({ src: string | null; alt: string | null; x: number | null; y: number | null } | null)[] | null>(
    `*[_id == "siteAssets"][0].transferImages[0...10]{ "src": asset->url, alt, "x": hotspot.x, "y": hotspot.y }`,
  );
  return (rows ?? []).flatMap((r) =>
    r?.src
      ? [
          {
            src: r.src,
            alt: r.alt ?? '',
            position: typeof r.x === 'number' && typeof r.y === 'number' ? `${Math.round(r.x * 100)}% ${Math.round(r.y * 100)}%` : undefined,
          },
        ]
      : [],
  );
}
