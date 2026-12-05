/** Client-safe production project form model (productionProject document ⇄ editor state). */

import { randomKey } from './image';
import type { AdminImage, DocStatus } from './types';

export interface Localized {
  tr?: string;
  en?: string;
}

/** Editor state. Top-level keys map 1:1 to productionProject fields (field-level patches). */
export interface ProductionForm {
  [key: string]: unknown;
  brand: string;
  title: string;
  slug: string;
  year: number | null;
  agency: string;
  description: Localized;
  images: AdminImage[];
  imageAlt: string;
  photographers: string[];
  retouchers: string[];
}

export interface ProductionDocRaw {
  brand?: string;
  title?: string;
  slug?: { current?: string };
  year?: number;
  agency?: string;
  description?: Localized;
  images?: (Partial<AdminImage> & { asset?: { _ref?: string } })[];
  imageAlt?: string;
  photographers?: { _ref?: string }[];
  retouchers?: { _ref?: string }[];
}

export function productionToForm(doc: ProductionDocRaw | null): ProductionForm {
  const refs = (v?: { _ref?: string }[]) => (v ?? []).map((r) => r._ref).filter((x): x is string => Boolean(x));
  return {
    brand: doc?.brand ?? '',
    title: doc?.title ?? '',
    slug: doc?.slug?.current ?? '',
    year: doc?.year ?? null,
    agency: doc?.agency ?? '',
    description: { tr: doc?.description?.tr ?? '', en: doc?.description?.en ?? '' },
    images: (doc?.images ?? [])
      .filter((i) => i.asset?._ref)
      .map((i) => ({
        _type: 'image',
        _key: i._key ?? randomKey(),
        asset: { _type: 'reference', _ref: i.asset!._ref! },
        ...(i.hotspot ? { hotspot: i.hotspot } : {}),
        ...(i.crop ? { crop: i.crop } : {}),
      })),
    imageAlt: doc?.imageAlt ?? '',
    photographers: refs(doc?.photographers),
    retouchers: refs(doc?.retouchers),
  };
}

export interface ProductionListItem {
  _id: string;
  brand: string;
  title: string;
  slug: string;
  year: number | null;
  cover: string | null;
  imageCount: number;
  orderRank: string;
  status: DocStatus;
  updatedAt: string;
}
