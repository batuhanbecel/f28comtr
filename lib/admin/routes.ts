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
      return `/admin/pages/${type}`;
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
};
