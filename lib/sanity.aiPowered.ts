import { sanityFetch } from '@/lib/sanity.fetch';
import type { AiPoweredWork, AiPoweredWorkImage } from '@/lib/aiPoweredWorks';
import { normalizeWorkCategory } from '@/lib/aiPoweredWorks';
import type { AiPortfolioData } from '@/lib/aiPoweredPortfolio.shared';
import { toNameCase } from '@/lib/displayCase';
import { CREDIT_PERSON } from '@/lib/artistRoles';

// Fields shared by the per-document "aiWork" type and the legacy
// "aiPoweredCollection.works[]" array member (identical field sets).
const AI_WORK_FIELDS = `
    brand,
    brandKey,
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
    }`;

// Published aiWork documents, in Studio order. In draft mode the client uses
// the "drafts" perspective, which returns drafts under their published _id,
// so the path filter only matters for raw (non-perspective) reads.
const AI_WORK_DOCS = `*[_type == "aiWork" && !(_id in path("drafts.**"))]`;

// Per-work fallback: aiWork documents first, then any legacy array work that
// has no "aiWork-<_key>" document yet. Publishing one aiWork before the
// migration has run therefore never hides the legacy works.
// GROQ has no array::concat — arrays join with "+" (null-safe via coalesce).
const AI_WORKS_QUERY = `coalesce(
  ${AI_WORK_DOCS} | order(orderRank asc, _createdAt asc){
    // Migrated ids are "aiWork-<legacy _key>": strip the prefix so ids (and
    // the slug fallback) stay what they were before the migration.
    "id": select(string::startsWith(_id, "aiWork-") => string::split(_id, "aiWork-")[1], _id),
    "slug": coalesce(slug.current, select(string::startsWith(_id, "aiWork-") => string::split(_id, "aiWork-")[1], _id)),${AI_WORK_FIELDS}
  },
  []
) + coalesce(
  *[_id == "aiPoweredCollection"][0].works[!(("aiWork-" + _key) in ${AI_WORK_DOCS}._id)]{
    "id": _key,
    "slug": coalesce(slug.current, _key),${AI_WORK_FIELDS}
  },
  []
)`;

const AI_PORTFOLIO_QUERY = `*[_type == "aiPortfolioItem"] | order(orderRank asc) {
  "src": image.asset->url,
  "tags": tags[]{
    "en": coalesce(@->en, en),
    "tr": coalesce(@->tr, tr)
  }
}`;

function deriveTagId(label: string): string {
  return (
    label
      .toLowerCase()
      .replace(/ı/g, 'i')
      .replace(/ş/g, 's')
      .replace(/ç/g, 'c')
      .replace(/ğ/g, 'g')
      .replace(/ü/g, 'u')
      .replace(/ö/g, 'o')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '') || 'tag'
  );
}

interface RawCreditPerson {
  slug?: string | null;
  fullName?: string | null;
}

interface RawCredits {
  photographers?: RawCreditPerson[] | null;
  aiArtistProfiles?: RawCreditPerson[] | null;
  aiArtists?: (string | null)[] | null;
  retouchers?: RawCreditPerson[] | null;
}

interface RawWorkImage {
  src?: string | null;
  width?: number | null;
  height?: number | null;
}

interface RawAiWork {
  id: string;
  slug?: string | null;
  brand: string;
  brandKey: string;
  title: string;
  description: string;
  category: string;
  images?: RawWorkImage[] | null;
  imageAlt: string;
  year: number;
  tags?: string[];
  instagramUrl?: string;
  agency?: string;
  credits?: RawCredits | null;
}

function normalizeWorkImages(raw: RawWorkImage[] | null | undefined): AiPoweredWorkImage[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((img): img is RawWorkImage & { src: string } =>
      typeof img?.src === 'string' && img.src.length > 0,
    )
    .map((img) => ({
      src: img.src,
      ...(typeof img.width === 'number' && img.width > 0 ? { width: img.width } : {}),
      ...(typeof img.height === 'number' && img.height > 0 ? { height: img.height } : {}),
    }));
}

function withCoverFields(
  work: Omit<AiPoweredWork, 'imageSrc' | 'imageWidth' | 'imageHeight'>,
): AiPoweredWork | null {
  const cover = work.images[0];
  if (!cover) return null;
  return {
    ...work,
    imageSrc: cover.src,
    imageWidth: cover.width,
    imageHeight: cover.height,
  };
}

function normalizePerson(p: RawCreditPerson): { slug?: string; fullName: string } | null {
  const fullName = typeof p?.fullName === 'string' && p.fullName.length > 0 ? p.fullName : null;
  if (!fullName) return null;
  return {
    fullName: toNameCase(fullName),
    ...(typeof p.slug === 'string' && p.slug.length > 0 ? { slug: p.slug } : {}),
  };
}

function normalizeCredits(raw: RawCredits | null | undefined): AiPoweredWork['credits'] {
  const photographers = Array.isArray(raw?.photographers)
    ? raw.photographers.map(normalizePerson).filter((p): p is NonNullable<typeof p> => p !== null)
    : [];
  const retouchers = Array.isArray(raw?.retouchers)
    ? raw.retouchers.map(normalizePerson).filter((p): p is NonNullable<typeof p> => p !== null)
    : [];
  const aiArtistProfiles = Array.isArray(raw?.aiArtistProfiles)
    ? raw.aiArtistProfiles.map(normalizePerson).filter((p): p is NonNullable<typeof p> => p !== null)
    : [];
  // Typed free-form in Studio, often in caps — same name casing as the roster.
  // A name that's also picked as a profile is listed once, with its link.
  const linkedNames = new Set(aiArtistProfiles.map((p) => p.fullName.toLocaleLowerCase('tr')));
  const typedAiArtists = Array.isArray(raw?.aiArtists)
    ? raw.aiArtists
        .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        .map((name) => ({ fullName: toNameCase(name.trim()) }))
        .filter((p) => !linkedNames.has(p.fullName.toLocaleLowerCase('tr')))
    : [];
  const aiArtists = [...aiArtistProfiles, ...typedAiArtists];
  if (photographers.length === 0 && retouchers.length === 0 && aiArtists.length === 0) {
    return undefined;
  }
  return { photographers, aiArtists, retouchers };
}

export async function getAiPoweredWorksFromSanity(): Promise<AiPoweredWork[]> {
  const result = await sanityFetch<RawAiWork[] | null>(AI_WORKS_QUERY);
  const works: AiPoweredWork[] = [];

  for (const w of result ?? []) {
    // brandKey is an optional editor field ("leave empty; automatic"). Do NOT
    // drop works that lack it — cms.ts derives a key from the brand name. Only
    // an id and at least one image are truly required.
    if (!w?.id) continue;
    const images = normalizeWorkImages(w.images);
    if (images.length === 0) continue;

    // Migrated documents are "aiWork-<legacy _key>": strip the prefix so ids
    // (and the slug fallback below) stay what they were in the legacy array.
    const id = w.id.replace(/^drafts\./, '').replace(/^aiWork-/, '');
    const slug = typeof w.slug === 'string' && w.slug.length > 0 ? w.slug : id;

    const base = {
      id,
      slug,
      brand: w.brand,
      brandKey: w.brandKey,
      title: w.title,
      description: w.description,
      category: normalizeWorkCategory(w.category),
      images,
      // Editors often leave alt empty — derive a meaningful fallback from brand/title.
      imageAlt: w.imageAlt?.trim() || [w.brand, w.title].filter(Boolean).join(' — ') || 'AI-powered work',
      year: w.year,
      tags: w.tags,
      instagramUrl: w.instagramUrl,
      agency: typeof w.agency === 'string' && w.agency.length > 0 ? w.agency : undefined,
      credits: normalizeCredits(w.credits),
    };

    const normalized = withCoverFields(base);
    if (normalized) works.push(normalized);
  }

  return works;
}

export async function getAiPoweredPortfolioFromSanity(): Promise<AiPortfolioData> {
  const result = await sanityFetch<
    | { src: string | null; tags: { en: string | null; tr: string | null }[] | null }[]
    | null
  >(AI_PORTFOLIO_QUERY);

  const tagMap = new Map<string, { id: string; en: string; tr: string }>();
  const items: AiPortfolioData['items'] = [];

  for (const item of result ?? []) {
    if (typeof item?.src !== 'string' || item.src.length === 0) continue;
    const itemTagIds: string[] = [];
    for (const t of item.tags ?? []) {
      if (!t || typeof t.en !== 'string' || t.en.length === 0) continue;
      const id = deriveTagId(t.en);
      if (!tagMap.has(id)) {
        tagMap.set(id, {
          id,
          en: t.en,
          tr: typeof t.tr === 'string' && t.tr.length > 0 ? t.tr : t.en,
        });
      }
      if (!itemTagIds.includes(id)) itemTagIds.push(id);
    }
    items.push({ src: item.src, tagIds: itemTagIds });
  }

  const tags = Array.from(tagMap.values()).sort((a, b) => a.en.localeCompare(b.en));
  return { tags, items };
}

export async function getAiPoweredPortfolioImagesFromSanity(): Promise<string[]> {
  const { items } = await getAiPoweredPortfolioFromSanity();
  return items.map((i) => i.src);
}

// Same per-work fallback as AI_WORKS_QUERY: aiWork docs plus unmigrated legacy works.
const AI_IMAGES_QUERY = `array::unique(array::compact(
  coalesce((${AI_WORK_DOCS} | order(orderRank asc, _createdAt asc))[].images[].asset->url, []) +
  coalesce((${AI_WORK_DOCS} | order(orderRank asc, _createdAt asc))[].image.asset->url, []) +
  coalesce(*[_id == "aiPoweredCollection"][0].works[!(("aiWork-" + _key) in ${AI_WORK_DOCS}._id)].images[].asset->url, []) +
  coalesce(*[_id == "aiPoweredCollection"][0].works[!(("aiWork-" + _key) in ${AI_WORK_DOCS}._id)].image.asset->url, [])
))`;

export async function getAiPoweredImagesFromSanity(): Promise<string[]> {
  const result = await sanityFetch<(string | null)[] | null>(AI_IMAGES_QUERY);
  return (result ?? []).filter((u): u is string => typeof u === 'string' && u.length > 0);
}

// Optional per-work SEO (aiWork.seo). Read separately so the list queries
// stay lean; legacy array works have no SEO fields. `id` is the public id
// from getAiPoweredWorks (the "aiWork-" prefix of migrated docs stripped).
const AI_WORK_SEO_QUERY = `*[_type == "aiWork" && _id in [$id, "aiWork-" + $id]][0].seo{
  title, description, "ogImage": ogImage.asset->url
}`;

export interface AiWorkSeoRaw {
  title?: string | null;
  description?: string | null;
  ogImage?: string | null;
}

/** Never throws: null keeps the page's default metadata. */
export async function getAiWorkSeoFromSanity(id: string): Promise<AiWorkSeoRaw | null> {
  if (typeof id !== 'string' || !/^[A-Za-z0-9._-]{1,128}$/.test(id)) return null;
  try {
    return (await sanityFetch<AiWorkSeoRaw | null>(AI_WORK_SEO_QUERY, { id })) ?? null;
  } catch (error) {
    console.error(`[CMS] aiWork SEO failed for ${id}:`, error);
    return null;
  }
}
