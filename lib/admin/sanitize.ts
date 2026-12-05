// Pure input whitelisting, no secrets: shared by server actions and client field configs.

import { randomKey } from './image';
import type { AdminImage } from './types';

/** Shared input whitelisting for the artists / production / portfolio modules (server actions get untrusted JSON). */

export const str = (v: unknown, max = 2000) => (typeof v === 'string' ? v.slice(0, max) : undefined);

export const strList = (v: unknown, max = 60) =>
  Array.isArray(v)
    ? v
        .filter((x): x is string => typeof x === 'string' && x.trim() !== '')
        .slice(0, max)
        .map((x) => x.trim().slice(0, 120))
    : undefined;

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
export const isPlainId = (v: unknown): v is string => typeof v === 'string' && ID_RE.test(v) && !v.startsWith('drafts.');

export const refList = (v: unknown, max = 40) =>
  Array.isArray(v)
    ? v.filter(isPlainId).slice(0, max).map((ref) => ({ _type: 'reference' as const, _ref: ref, _key: randomKey() }))
    : undefined;

const ASSET_RE = /^image-[a-f0-9]+-\d+x\d+-[a-z0-9]+$/i;
const KEY_RE = /^[A-Za-z0-9_-]{1,64}$/;
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function unit(v: unknown, keys: string[]): Record<string, number> | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const out: Record<string, number> = {};
  for (const k of keys) {
    const n = num((v as Record<string, unknown>)[k]);
    if (n === null || n < 0 || n > 1) return undefined;
    out[k] = n;
  }
  return out;
}

/** One Sanity image value (asset ref + hotspot/crop kept). Null when the asset ref is not valid. */
export function sanitizeImage(raw: unknown): AdminImage | null {
  const img = raw as Partial<AdminImage> | null;
  const ref = img?.asset?._ref;
  if (typeof ref !== 'string' || !ASSET_RE.test(ref)) return null;
  const out: AdminImage = {
    _type: 'image',
    _key: typeof img?._key === 'string' && KEY_RE.test(img._key) ? img._key : randomKey(),
    asset: { _type: 'reference', _ref: ref },
  };
  const hotspot = unit(img?.hotspot, ['x', 'y', 'height', 'width']);
  const crop = unit(img?.crop, ['top', 'bottom', 'left', 'right']);
  if (hotspot) out.hotspot = hotspot as AdminImage['hotspot'];
  if (crop) out.crop = crop as AdminImage['crop'];
  return out;
}

export function sanitizeImages(v: unknown, max = 200): AdminImage[] | undefined {
  if (!Array.isArray(v)) return undefined;
  return v.slice(0, max).map(sanitizeImage).filter((x): x is AdminImage => x !== null);
}

/** Sanity image field without _key (single image fields, e.g. photographer.preview). */
export function toSingleImage(img: AdminImage | null): Record<string, unknown> | null {
  if (!img) return null;
  const { _key, alt, ...rest } = img;
  void _key;
  void alt;
  return rest;
}

export const ORDER_RANK_RE = /^[0-9a-z|:]{1,64}$/i;

export const message = (e: unknown) => (e instanceof Error ? e.message : 'Beklenmeyen hata.');
