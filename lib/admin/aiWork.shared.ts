/** Client-safe AI work form model (aiWork document ⇄ editor state). */

import type { AdminImage, DocStatus, SanityReference } from './types';

export const AI_WORK_CATEGORIES = [
  { value: 'fullAi', label: 'Tamamen YZ (Full AI)' },
  { value: 'hybrid', label: 'Hibrit (Hybrid)' },
] as const;
export type AiWorkCategory = (typeof AI_WORK_CATEGORIES)[number]['value'];

export interface AiWorkCreditsForm {
  photographers: string[];
  aiArtistProfiles: string[];
  aiArtists: string[];
  retouchers: string[];
}

/** Editor state. Top-level keys map 1:1 to aiWork fields (field-level patches). */
export interface AiWorkForm {
  [key: string]: unknown;
  brand: string;
  title: string;
  slug: string;
  category: AiWorkCategory;
  description: string;
  year: number | null;
  agency: string;
  tags: string[];
  imageAlt: string;
  instagramUrl: string;
  images: AdminImage[];
  credits: AiWorkCreditsForm;
  /** Legacy hidden single image (pre-gallery works); the editor offers to move it into `images`. */
  image: AdminImage | null;
}

export interface AiWorkListItem {
  _id: string;
  brand: string;
  title: string;
  slug: string;
  category: string;
  year: number | null;
  cover: string | null;
  imageCount: number;
  orderRank: string;
  status: DocStatus;
  updatedAt: string;
}

export interface AiWorkDocRaw {
  brand?: string;
  title?: string;
  slug?: { current?: string };
  category?: string;
  description?: string;
  year?: number;
  agency?: string;
  tags?: string[];
  imageAlt?: string;
  instagramUrl?: string;
  images?: AdminImage[];
  image?: AdminImage;
  brandKey?: string;
  orderRank?: string;
  credits?: {
    photographers?: SanityReference[];
    aiArtistProfiles?: SanityReference[];
    aiArtists?: string[];
    retouchers?: SanityReference[];
  };
}

const refs = (list: SanityReference[] | undefined) =>
  (list ?? []).map((r) => r?._ref).filter((r): r is string => typeof r === 'string');

export function aiWorkToForm(doc: AiWorkDocRaw | null): AiWorkForm {
  return {
    brand: doc?.brand ?? '',
    title: doc?.title ?? '',
    slug: doc?.slug?.current ?? '',
    category: doc?.category === 'hybrid' ? 'hybrid' : 'fullAi',
    description: doc?.description ?? '',
    year: typeof doc?.year === 'number' ? doc.year : null,
    agency: doc?.agency ?? '',
    tags: doc?.tags ?? [],
    imageAlt: doc?.imageAlt ?? '',
    instagramUrl: doc?.instagramUrl ?? '',
    images: (doc?.images ?? []).filter((img) => img?.asset?._ref),
    credits: {
      photographers: refs(doc?.credits?.photographers),
      aiArtistProfiles: refs(doc?.credits?.aiArtistProfiles),
      aiArtists: doc?.credits?.aiArtists ?? [],
      retouchers: refs(doc?.credits?.retouchers),
    },
    image: doc?.image?.asset?._ref ? doc.image : null,
  };
}
