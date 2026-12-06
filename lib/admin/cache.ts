import 'server-only';

import { revalidatePath } from 'next/cache';

import { pathsForDocument, type RevalidateDoc } from '@/lib/revalidatePaths';

import { adminClient } from './client';

/**
 * "Siteyi yenile" (cache.purge): revalidates the root layout (every page) plus
 * every path `pathsForDocument` names for each published document, so the
 * list stays correct when a new type adds its own paths there.
 */

export interface PurgePlan {
  /** Literal paths → revalidatePath(path). */
  pages: string[];
  /** Dynamic route patterns ("/x/[slug]") → revalidatePath(path, 'page'). */
  patterns: string[];
}

/** Pure: unique, sorted paths for the given documents. */
export function collectPurgePaths(docs: RevalidateDoc[]): PurgePlan {
  const pages = new Set<string>(['/']);
  const patterns = new Set<string>();
  for (const doc of docs) {
    if (!doc || typeof doc._type !== 'string') continue;
    for (const path of pathsForDocument(doc)) {
      if (typeof path !== 'string' || !path.startsWith('/')) continue;
      (path.includes('[') ? patterns : pages).add(path);
    }
  }
  return { pages: [...pages].sort(), patterns: [...patterns].sort() };
}

/** Published public documents (no drafts or release versions, no private `admin.*`, no assets or system docs). */
const PURGE_QUERY = `*[!(_id in path("drafts.**")) && !(_id in path("versions.**")) && !(_id in path("admin.**")) && !(_id in path("_.**")) && !string::startsWith(_type, "sanity.") && !string::startsWith(_type, "system.")]{_type, "slug": slug.current, pageKey}`;

export async function purgeSiteCache(): Promise<{ paths: number }> {
  const rows = await adminClient().fetch<{ _type: string; slug?: string | null; pageKey?: string | null }[]>(PURGE_QUERY);
  const plan = collectPurgePaths(
    rows.map((r) => ({ _type: r._type, slug: r.slug ?? undefined, pageKey: r.pageKey ?? undefined })),
  );
  revalidatePath('/', 'layout');
  for (const path of plan.pages) revalidatePath(path);
  for (const path of plan.patterns) revalidatePath(path, 'page');
  return { paths: plan.pages.length + plan.patterns.length };
}
