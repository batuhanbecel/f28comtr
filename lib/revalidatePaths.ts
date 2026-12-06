/**
 * Sanity document → site paths that render it. Shared by the Sanity webhook
 * (app/api/revalidate) and the custom /admin panel after it writes.
 *
 * Paths containing "[" are dynamic route patterns: revalidate them with
 * revalidatePath(path, 'page') so every generated page under it refreshes.
 */

export interface RevalidateDoc {
  _type: string;
  slug?: string;
  pageKey?: string;
}

export function pathsForDocument(doc: RevalidateDoc): string[] {
  const t = doc._type;
  switch (t) {
    case 'photographer':
      return doc.slug
        ? [`/${doc.slug}`, '/portfolios', '/about', '/']
        : ['/portfolios', '/about', '/'];

    case 'aiWork':
      // One work per document: the index, every detail page (prev/next links
      // on neighbours change too) and the home.
      return ['/ai-powered', '/ai-powered/works/[slug]', '/'];

    case 'aiPoweredCollection':
      // Legacy (archived) single document — still read as a fallback.
      // The collection holds every work, so also refresh all detail pages
      // (new slugs + edits to existing ones) via the dynamic route layout.
      return ['/ai-powered', '/ai-powered/works/[slug]', '/'];

    case 'aiPortfolioItem':
      // The home AI scene shows portfolio images too.
      return ['/ai-powered/portfolio', '/'];

    case 'productionProject':
      return ['/production', '/production/works/[slug]', '/'];

    case 'siteAssets':
      return ['/', '/about', '/production'];

    case 'homeV2PageCopy':
    case 'homeSelectedWorks':
      return ['/home-v2', '/'];

    case 'productionPageCopy':
      // Also holds the site-wide "Seçili İşler" list (home mosaic, About strip)
      return ['/production', '/', '/home-v2', '/about'];

    case 'aiPoweredPageCopy':
      return ['/ai-powered', '/ai-powered/portfolio'];

    case 'contactPageCopy':
      return ['/contact'];

    case 'aboutPageCopy':
      return ['/about'];

    case 'seoOverride':
      return seoPagePaths(doc.pageKey);

    // Served by proxy.ts from a 60 s in-memory cache; no page to revalidate.
    case 'redirect':
      return [];

    default:
      return [];
  }
}

function seoPagePaths(pageKey: string | undefined): string[] {
  switch (pageKey) {
    case 'home':
      return ['/'];
    case 'production':
      return ['/production'];
    case 'aiPowered':
      return ['/ai-powered'];
    case 'aiPoweredPortfolio':
      return ['/ai-powered/portfolio'];
    case 'portfolios':
      return ['/portfolios'];
    case 'about':
      return ['/about'];
    case 'contact':
      return ['/contact'];
    default:
      return [];
  }
}
