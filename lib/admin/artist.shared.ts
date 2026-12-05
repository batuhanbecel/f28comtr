/** Client-safe artist form model (photographer document ⇄ editor state). */

import { normalizeRoles, type ArtistRole } from '@/lib/artistRoles';

import { randomKey } from './image';
import type { AdminImage, DocStatus } from './types';

/** Top-level routes that a photographer slug (`/<slug>`) must not shadow. */
export const RESERVED_ARTIST_SLUGS = ['admin', 'studio', 'api', 'production', 'ai-powered', 'portfolios', 'about', 'contact', 'home-v2'];

/** Editor state. Top-level keys map 1:1 to photographer fields (field-level patches). */
export interface ArtistForm {
  [key: string]: unknown;
  fullName: string;
  name: string;
  slug: string;
  roles: ArtistRole[];
  preview: AdminImage | null;
  portfolioImages: AdminImage[];
}

export interface ArtistDocRaw {
  fullName?: string;
  name?: string;
  slug?: { current?: string };
  roles?: unknown;
  title?: unknown;
  preview?: { asset?: { _ref?: string }; hotspot?: AdminImage['hotspot']; crop?: AdminImage['crop'] } | null;
  portfolioImages?: (Partial<AdminImage> & { asset?: { _ref?: string } })[] | null;
}

function toImage(raw: { asset?: { _ref?: string }; _key?: string; hotspot?: AdminImage['hotspot']; crop?: AdminImage['crop'] } | null | undefined): AdminImage | null {
  const ref = raw?.asset?._ref;
  if (!ref) return null;
  const img: AdminImage = { _type: 'image', _key: raw?._key ?? randomKey(), asset: { _type: 'reference', _ref: ref } };
  if (raw?.hotspot) img.hotspot = raw.hotspot;
  if (raw?.crop) img.crop = raw.crop;
  return img;
}

export function artistToForm(doc: ArtistDocRaw | null): ArtistForm {
  return {
    fullName: doc?.fullName ?? '',
    name: doc?.name ?? '',
    slug: doc?.slug?.current ?? '',
    // Legacy docs only have the single hidden `title`: normalizeRoles reads either shape.
    roles: doc ? normalizeRoles(Array.isArray(doc.roles) && doc.roles.length ? doc.roles : doc.title) : [],
    preview: toImage(doc?.preview),
    portfolioImages: (doc?.portfolioImages ?? []).map(toImage).filter((x): x is AdminImage => x !== null),
  };
}

export interface ArtistListItem {
  _id: string;
  fullName: string;
  slug: string;
  roles: ArtistRole[];
  thumb: string | null;
  imageCount: number;
  orderRank: string;
  status: DocStatus;
  updatedAt: string;
}
