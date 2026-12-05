/** Client-safe Sanity asset helpers for admin thumbnails. */

import { dataset, projectId } from '@/sanity/env';

import type { AdminImage } from './types';

const ASSET_REF_RE = /^image-([a-f0-9]+)-(\d+)x(\d+)-([a-z0-9]+)$/i;

/** "image-<hash>-<w>x<h>-<ext>" → CDN URL (keeps the -WxH suffix that lib/imageSizes reads). */
export function assetUrl(ref: string | undefined | null): string | null {
  if (!ref) return null;
  const m = ASSET_REF_RE.exec(ref);
  if (!m) return null;
  return `https://cdn.sanity.io/images/${projectId}/${dataset}/${m[1]}-${m[2]}x${m[3]}.${m[4]}`;
}

export function assetDimensions(ref: string | undefined | null): { width: number; height: number } | null {
  const m = ref ? ASSET_REF_RE.exec(ref) : null;
  return m ? { width: Number(m[2]), height: Number(m[3]) } : null;
}

export function randomKey(): string {
  return Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
}

export function imageFromAsset(assetId: string, alt?: string): AdminImage {
  return { _type: 'image', _key: randomKey(), asset: { _type: 'reference', _ref: assetId }, ...(alt ? { alt } : {}) };
}
