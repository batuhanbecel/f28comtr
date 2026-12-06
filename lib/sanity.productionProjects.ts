import { sanityFetch } from '@/lib/sanity.fetch';
import { toNameCase } from '@/lib/displayCase';
import { CREDIT_PERSON } from '@/lib/artistRoles';
import type { CreditPerson, AiPoweredWorkImage } from '@/lib/aiPoweredWorks';
import type { Lang } from '@/lib/translations';

export interface ProductionProject {
  id: string;
  slug: string;
  brand: string;
  title: string;
  year?: number;
  agency?: string;
  description: Partial<Record<Lang, string>>;
  images: AiPoweredWorkImage[];
  /** First image — list cover and OG image. */
  imageSrc: string;
  imageAlt: string;
  photographers: CreditPerson[];
  retouchers: CreditPerson[];
}

const PROJECTS_QUERY = `*[_type == "productionProject" && defined(slug.current)] | order(orderRank asc) {
  "id": _id,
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

type RawPerson = { slug?: string | null; fullName?: string | null } | null;
type RawProject = Omit<ProductionProject, 'imageSrc' | 'photographers' | 'retouchers' | 'description' | 'imageAlt'> & {
  description?: Partial<Record<Lang, string>> | null;
  imageAlt?: string | null;
  photographers?: RawPerson[] | null;
  retouchers?: RawPerson[] | null;
};

function people(list: RawPerson[] | null | undefined): CreditPerson[] {
  return (list ?? [])
    .filter((p): p is { slug?: string | null; fullName: string } => Boolean(p?.fullName))
    .map((p) => ({ slug: p.slug ?? undefined, fullName: toNameCase(p.fullName) }));
}

export async function getProductionProjectsFromSanity(): Promise<ProductionProject[]> {
  const raw = await sanityFetch<RawProject[] | null>(PROJECTS_QUERY);
  return (raw ?? [])
    .filter((p) => p.slug && p.images?.length)
    .map((p) => ({
      ...p,
      description: p.description ?? {},
      imageSrc: p.images[0].src,
      imageAlt: p.imageAlt?.trim() || [p.brand, p.title].filter(Boolean).join(' — '),
      photographers: people(p.photographers),
      retouchers: people(p.retouchers),
    }));
}

// Optional per-project SEO (productionProject.seo, localized title/description).
// Read separately so the list query stays lean.
const PROJECT_SEO_QUERY = `*[_type == "productionProject" && _id == $id][0].seo{
  title, description, "ogImage": ogImage.asset->url
}`;

export interface ProductionProjectSeoRaw {
  title?: Partial<Record<Lang, string>> | null;
  description?: Partial<Record<Lang, string>> | null;
  ogImage?: string | null;
}

/** Never throws: null keeps the page's default metadata. */
export async function getProductionProjectSeoFromSanity(id: string): Promise<ProductionProjectSeoRaw | null> {
  if (typeof id !== 'string' || !/^[A-Za-z0-9._-]{1,128}$/.test(id)) return null;
  try {
    return (await sanityFetch<ProductionProjectSeoRaw | null>(PROJECT_SEO_QUERY, { id })) ?? null;
  } catch (error) {
    console.error(`[CMS] productionProject SEO failed for ${id}:`, error);
    return null;
  }
}
