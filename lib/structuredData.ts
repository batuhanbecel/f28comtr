import type { SiteContactInfo } from '@/context/LanguageContext';
import { PUBLIC_SITE_ROUTES } from '@/lib/siteRoutes';
import { absoluteUrl } from '@/lib/siteUrl';
import { SITE_NAME } from '@/lib/seo';
import type { Lang } from '@/lib/translations';

const ORG_DESCRIPTION: Record<Lang, string> = {
  en: 'Professional photography, video, CGI, and AI-powered production agency in Istanbul since 2008.',
  tr: '2008’den beri İstanbul merkezli profesyonel fotoğraf, video, CGI ve AI destekli prodüksiyon ajansı.',
};

export function getOrganizationStructuredData(
  siteUrl: string,
  info: SiteContactInfo,
  lang: Lang,
) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: SITE_NAME,
    url: siteUrl,
    logo: absoluteUrl('/icon'),
    email: info.email,
    description: ORG_DESCRIPTION[lang],
    address: {
      '@type': 'PostalAddress',
      streetAddress: info.address,
      addressLocality: 'Şişli',
      addressRegion: 'İstanbul',
      postalCode: '34387',
      addressCountry: 'TR',
    },
    contactPoint: {
      '@type': 'ContactPoint',
      contactType: 'customer service',
      email: info.email,
      url: `${siteUrl}/contact`,
      availableLanguage: ['English', 'Turkish'],
    },
    sameAs: [info.instagram, info.linkedin],
    foundingDate: '2008',
    knowsAbout: [
      'Photography',
      'Videography',
      'Retouching',
      'CGI',
      'AI-Powered Production',
      'Commercial Photography',
    ],
  };
}

export function getWebsiteStructuredData(siteUrl: string, photographerIds: string[] = []) {
  const staticParts = PUBLIC_SITE_ROUTES.map((route) => ({
    '@type': 'WebPage' as const,
    url: `${siteUrl}${route.path}`,
  }));

  const photographerParts = photographerIds.map((id) => ({
    '@type': 'WebPage' as const,
    url: `${siteUrl}/${id}`,
  }));

  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: SITE_NAME,
    // Short forms people search for; Google picks the site name from these.
    alternateName: ['f/2.8 Production', 'f/2.8', 'f28'],
    url: siteUrl,
    publisher: { '@type': 'Organization', name: SITE_NAME, url: siteUrl },
    inLanguage: ['en', 'tr'],
    hasPart: [...staticParts, ...photographerParts],
  };
}

export interface CreativeWorkInput {
  /** Absolute page URL. */
  url: string;
  name: string;
  description?: string;
  /** Absolute image URLs, cover first. */
  images?: string[];
  brand?: string;
  year?: number;
  keywords?: string[];
  /** Credited people (photographers, retouchers, AI artists). */
  creators?: string[];
  inLanguage?: Lang;
}

/**
 * schema.org CreativeWork for a work detail page (AI works and production
 * projects). The studio is the producer/publisher; the client brand is the
 * "about" subject. Empty fields are left out.
 */
export function getCreativeWorkStructuredData(siteUrl: string, work: CreativeWorkInput) {
  const images = (work.images ?? []).filter((src) => typeof src === 'string' && src.startsWith('http')).slice(0, 6);
  const creators = (work.creators ?? []).filter(Boolean);
  const keywords = (work.keywords ?? []).filter(Boolean);
  const org = { '@type': 'Organization' as const, name: SITE_NAME, url: siteUrl };
  return {
    '@context': 'https://schema.org',
    '@type': 'CreativeWork',
    name: work.name,
    url: work.url,
    ...(work.description ? { description: work.description } : {}),
    ...(images.length ? { image: images.length === 1 ? images[0] : images, thumbnailUrl: images[0] } : {}),
    ...(work.brand ? { about: { '@type': 'Brand', name: work.brand } } : {}),
    ...(work.year ? { dateCreated: String(work.year) } : {}),
    ...(keywords.length ? { keywords: keywords.join(', ') } : {}),
    ...(creators.length ? { creator: creators.map((name) => ({ '@type': 'Person', name })) } : {}),
    ...(work.inLanguage ? { inLanguage: work.inLanguage } : {}),
    producer: org,
    publisher: org,
    isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: siteUrl },
  };
}

/** JSON for a <script type="application/ld+json"> — escapes "<" so CMS text cannot close the tag. */
export function jsonLdString(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}
