import type { Capability } from './permissions';

/** Client-safe admin URLs per document type — modules add their detail routes here. */

export function publishedId(id: string): string {
  return id.replace(/^drafts\./, '');
}

export function adminHrefFor(type: string, id: string): string {
  const pid = encodeURIComponent(publishedId(id));
  switch (type) {
    case 'aiWork':
      return `/admin/ai-works/${pid}`;
    case 'photographer':
      return `/admin/artists/${pid}`;
    case 'productionProject':
      return `/admin/production/${pid}`;
    case 'aiPortfolioItem':
      return '/admin/ai-portfolio';
    case 'siteAssets':
      return '/admin/assets';
    case 'seoOverride':
      return `/admin/seo/${pid}`;
    case 'homeV2PageCopy':
    case 'productionPageCopy':
    case 'aiPoweredPageCopy':
    case 'contactPageCopy':
    case 'aboutPageCopy':
      return `/admin/pages/${type}`;
    case 'adminUser':
      return `/admin/users/${pid}`;
    case 'adminMessage':
      return `/admin/messages/${pid}`;
    case 'sanity.imageAsset':
      return `/admin/media/${pid}`;
    case 'redirect':
      return `/admin/redirects/${pid}`;
    default:
      return '/admin';
  }
}

export const TYPE_LABELS: Record<string, string> = {
  aiWork: 'AI çalışma',
  photographer: 'Sanatçı',
  productionProject: 'Prodüksiyon',
  aiPortfolioItem: 'AI portfolyo',
  siteAssets: 'Site görselleri',
  seoOverride: 'SEO',
  homeV2PageCopy: 'Anasayfa',
  productionPageCopy: 'Prodüksiyon sayfası',
  aiPoweredPageCopy: 'AI sayfası',
  contactPageCopy: 'İletişim sayfası',
  aboutPageCopy: 'Hakkımızda sayfası',
  adminUser: 'Kullanıcı',
  adminMessage: 'Mesaj',
  'sanity.imageAsset': 'Görsel',
  redirect: 'Yönlendirme',
};

/** Revision history of a document (F3). */
export function adminRevisionsHref(id: string, type: string): string {
  return `/admin/revisions/${encodeURIComponent(publishedId(id))}?type=${encodeURIComponent(type)}`;
}

/** New scheduled publish/unpublish for a document (F4). */
export function adminScheduleHref(id: string, type: string): string {
  return `/admin/schedule/new?id=${encodeURIComponent(publishedId(id))}&type=${encodeURIComponent(type)}`;
}

/** Public site URL of a document, or null when it has no page of its own. */
export function publicHrefFor(type: string, slug?: string | null): string | null {
  const s = typeof slug === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) ? slug : null;
  switch (type) {
    case 'aiWork':
      return s ? `/ai-powered/works/${s}` : '/ai-powered';
    case 'productionProject':
      return s ? `/production/works/${s}` : '/production';
    case 'photographer':
      return s ? `/${s}` : '/portfolios';
    case 'aiPortfolioItem':
      return '/ai-powered/portfolio';
    case 'homeV2PageCopy':
    case 'siteAssets':
      return '/';
    case 'productionPageCopy':
      return '/production';
    case 'aiPoweredPageCopy':
      return '/ai-powered';
    case 'contactPageCopy':
      return '/contact';
    case 'aboutPageCopy':
      return '/about';
    default:
      return null;
  }
}

/** Capability needed to open a document's admin editor (dashboard links hide when missing). */
export function editCapabilityFor(type: string): Capability {
  switch (type) {
    case 'aiPortfolioItem':
      return 'portfolio.manage';
    case 'homeV2PageCopy':
    case 'productionPageCopy':
    case 'aiPoweredPageCopy':
    case 'contactPageCopy':
    case 'aboutPageCopy':
      return 'pages.edit';
    case 'siteAssets':
      return 'assets.edit';
    case 'seoOverride':
      return 'seo.edit';
    default:
      return 'content.edit';
  }
}
