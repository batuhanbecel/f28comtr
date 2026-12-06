import type { ImageLoaderProps } from 'next/image';

/**
 * Sanity image CDN loader for next/image.
 *
 * Sanity originals can be 10k+ px wide; letting /_next/image download and
 * resize them is slow (504s in dev) and burns Vercel optimization quota.
 * Sanity's CDN resizes at its own edge, so we hand it width/quality/format
 * params instead and keep /public images on the default optimizer.
 */

const SANITY_CDN_RE = /^https:\/\/cdn\.sanity\.io\/images\//;

/** True when the URL is served by Sanity's image CDN */
export function isSanityImageUrl(url: string): boolean {
  return SANITY_CDN_RE.test(url);
}

export function sanityImageLoader({ src, width, quality }: ImageLoaderProps): string {
  const url = new URL(src);
  url.searchParams.set('w', String(width));
  url.searchParams.set('q', String(quality ?? 75));
  url.searchParams.set('fit', 'max');
  url.searchParams.set('auto', 'format');
  return url.toString();
}

/**
 * A 24px-wide blurred copy of a Sanity image, for `blurDataURL`. Next puts the
 * value straight into a `background-image`, so a URL works like a data URI —
 * and Sanity's own CDN makes it, so no build-time metadata is needed. Without
 * one, a first-screen photograph is a black box until it decodes.
 */
export function sanityLqipUrl(src: string): string | undefined {
  if (!isSanityImageUrl(src)) return undefined;
  const url = new URL(src);
  url.searchParams.set('w', '24');
  url.searchParams.set('q', '20');
  url.searchParams.set('blur', '20');
  url.searchParams.set('fit', 'max');
  url.searchParams.set('auto', 'format');
  return url.toString();
}
