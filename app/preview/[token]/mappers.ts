/**
 * Pure mappers for the shared-preview route (/preview/[token]): raw Sanity
 * rows of ONE draft document → the props the public detail components take.
 *
 * Ported from the public mappers (lib/sanity.aiPowered.ts,
 * lib/sanity.productionProjects.ts, lib/sanity.photographers.ts) so the
 * public pages stay untouched. Differences on purpose: a draft without images
 * still renders (the page says so instead of 404ing), and nothing here reads
 * other documents. Keep the GROQ projections in step with those files.
 */

import type { AiPoweredCredits, AiPoweredWorkImage, CreditPerson, WorkCategory } from '@/lib/aiPoweredWorks';
import { normalizeWorkCategory } from '@/lib/aiPoweredWorks';
import { CREDIT_PERSON, normalizeRoles, ROLES_GROQ, type ArtistRole } from '@/lib/artistRoles';
import { toNameCase } from '@/lib/displayCase';
import type { Lang } from '@/lib/translations';

/* ── GROQ projections ──────────────────────────────────────────────────── */

/** Same fields as AI_WORK_FIELDS in lib/sanity.aiPowered.ts (aiWork documents only). */
export const AI_WORK_PREVIEW_FIELDS = `{
  "slug": slug.current,
  brand,
  title,
  description,
  category,
  "images": select(
    count(images) > 0 => images[]{
      "src": asset->url,
      "width": asset->metadata.dimensions.width,
      "height": asset->metadata.dimensions.height
    },
    defined(image.asset) => [{
      "src": image.asset->url,
      "width": image.asset->metadata.dimensions.width,
      "height": image.asset->metadata.dimensions.height
    }],
    []
  ),
  imageAlt,
  year,
  tags,
  instagramUrl,
  agency,
  "credits": {
    "photographers": credits.photographers[]->${CREDIT_PERSON},
    "aiArtistProfiles": credits.aiArtistProfiles[]->${CREDIT_PERSON},
    "aiArtists": credits.aiArtists,
    "retouchers": credits.retouchers[]->${CREDIT_PERSON}
  }
}`;

/** Same fields as PROJECTS_QUERY in lib/sanity.productionProjects.ts. */
export const PRODUCTION_PREVIEW_FIELDS = `{
  "slug": slug.current,
  brand,
  title,
  year,
  agency,
  description,
  imageAlt,
  "images": images[defined(asset)]{
    "src": asset->url,
    "width": asset->metadata.dimensions.width,
    "height": asset->metadata.dimensions.height
  },
  "photographers": photographers[]->${CREDIT_PERSON},
  "retouchers": retouchers[]->${CREDIT_PERSON}
}`;

/** Same fields as lib/sanity.photographers.ts (list + portfolio images in one read). */
export const PHOTOGRAPHER_PREVIEW_FIELDS = `{
  "slug": slug.current,
  name,
  fullName,
  "roles": ${ROLES_GROQ},
  "preview": preview.asset->url,
  "images": portfolioImages[].asset->url
}`;

/* ── Shared helpers ────────────────────────────────────────────────────── */

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

interface RawPerson {
  slug?: string | null;
  fullName?: string | null;
}

interface RawImage {
  src?: string | null;
  width?: number | null;
  height?: number | null;
}

export function previewImages(raw: unknown): AiPoweredWorkImage[] {
  if (!Array.isArray(raw)) return [];
  return (raw as (RawImage | null)[])
    .filter((img): img is RawImage & { src: string } => typeof img?.src === 'string' && img.src.length > 0)
    .map((img) => ({
      src: img.src,
      ...(typeof img.width === 'number' && img.width > 0 ? { width: img.width } : {}),
      ...(typeof img.height === 'number' && img.height > 0 ? { height: img.height } : {}),
    }));
}

function person(p: RawPerson | null | undefined): CreditPerson | null {
  const fullName = str(p?.fullName);
  if (!fullName) return null;
  const slug = str(p?.slug);
  return { fullName: toNameCase(fullName), ...(slug ? { slug } : {}) };
}

function people(list: unknown): CreditPerson[] {
  return Array.isArray(list) ? (list as (RawPerson | null)[]).map(person).filter((p): p is CreditPerson => p !== null) : [];
}

const year = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined);

/* ── aiWork ────────────────────────────────────────────────────────────── */

export interface AiWorkPreview {
  slug: string;
  brand: string;
  title: string;
  description: string;
  category: WorkCategory;
  images: AiPoweredWorkImage[];
  imageAlt: string;
  year?: number;
  tags: string[];
  instagramUrl?: string;
  agency?: string;
  credits: AiPoweredCredits;
}

/** Same credit rules as normalizeCredits in lib/sanity.aiPowered.ts. */
function aiCredits(raw: Record<string, unknown> | null | undefined): AiPoweredCredits {
  const profiles = people(raw?.aiArtistProfiles);
  const linked = new Set(profiles.map((p) => p.fullName.toLocaleLowerCase('tr')));
  const typed = Array.isArray(raw?.aiArtists)
    ? (raw.aiArtists as unknown[])
        .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        .map((name) => ({ fullName: toNameCase(name.trim()) }))
        .filter((p) => !linked.has(p.fullName.toLocaleLowerCase('tr')))
    : [];
  return {
    photographers: people(raw?.photographers),
    aiArtists: [...profiles, ...typed],
    retouchers: people(raw?.retouchers),
  };
}

export function mapAiWorkPreview(raw: Record<string, unknown> | null | undefined, fallbackSlug: string): AiWorkPreview | null {
  if (!raw) return null;
  const brand = str(raw.brand);
  const title = str(raw.title);
  const tags = Array.isArray(raw.tags) ? (raw.tags as unknown[]).filter((t): t is string => typeof t === 'string' && t.trim().length > 0) : [];
  return {
    slug: str(raw.slug) || fallbackSlug,
    brand,
    title,
    description: str(raw.description),
    category: normalizeWorkCategory(typeof raw.category === 'string' ? raw.category : null),
    images: previewImages(raw.images),
    imageAlt: str(raw.imageAlt) || [brand, title].filter(Boolean).join(' — ') || 'AI-powered work',
    year: year(raw.year),
    tags,
    ...(/^https?:\/\//i.test(str(raw.instagramUrl)) ? { instagramUrl: str(raw.instagramUrl) } : {}),
    ...(str(raw.agency) ? { agency: str(raw.agency) } : {}),
    credits: aiCredits(raw.credits as Record<string, unknown> | null),
  };
}

/* ── productionProject ─────────────────────────────────────────────────── */

export interface ProductionPreview {
  slug: string;
  brand: string;
  title: string;
  year?: number;
  agency?: string;
  description: Partial<Record<Lang, string>>;
  images: AiPoweredWorkImage[];
  imageAlt: string;
  photographers: CreditPerson[];
  retouchers: CreditPerson[];
}

export function mapProductionPreview(
  raw: Record<string, unknown> | null | undefined,
  fallbackSlug: string,
): ProductionPreview | null {
  if (!raw) return null;
  const brand = str(raw.brand);
  const title = str(raw.title);
  const d = raw.description && typeof raw.description === 'object' ? (raw.description as Record<string, unknown>) : {};
  const description: Partial<Record<Lang, string>> = {
    ...(str(d.tr) ? { tr: str(d.tr) } : {}),
    ...(str(d.en) ? { en: str(d.en) } : {}),
  };
  return {
    slug: str(raw.slug) || fallbackSlug,
    brand,
    title,
    year: year(raw.year),
    ...(str(raw.agency) ? { agency: str(raw.agency) } : {}),
    description,
    images: previewImages(raw.images),
    imageAlt: str(raw.imageAlt) || [brand, title].filter(Boolean).join(' — ') || 'Production',
    photographers: people(raw.photographers),
    retouchers: people(raw.retouchers),
  };
}

/** Same language fallback as the public production detail page. */
export function productionDescription(p: ProductionPreview, lang: Lang): string {
  return p.description[lang] || p.description.en || p.description.tr || '';
}

/* ── photographer ──────────────────────────────────────────────────────── */

export interface PhotographerPreview {
  slug: string;
  fullName: string;
  roles: ArtistRole[];
  /** Cover image URL, '' when the draft has none yet. */
  preview: string;
  images: string[];
}

export function mapPhotographerPreview(
  raw: Record<string, unknown> | null | undefined,
  fallbackSlug: string,
): PhotographerPreview | null {
  if (!raw) return null;
  const fullName = str(raw.fullName) || str(raw.name);
  return {
    slug: str(raw.slug) || fallbackSlug,
    fullName: fullName ? toNameCase(fullName) : '',
    roles: normalizeRoles(raw.roles),
    preview: str(raw.preview),
    images: Array.isArray(raw.images) ? (raw.images as unknown[]).filter((u): u is string => typeof u === 'string' && u.length > 0) : [],
  };
}
