import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { AiWorkGalleryColumn } from '@/app/ai-powered/components/AiWorkGalleryColumn';
import { CaseCta, CaseLayout, CaseMore, CasePeople, CaseRail, type CaseMetaItem } from '@/components/CaseStudy';
import { formatRoles } from '@/lib/artistRoles';
import { Footer } from '@/components/Footer';
import { getAiPoweredWorks, getSiteContact, getPageCopy } from '@/lib/cms';
import { toTagCase } from '@/lib/displayCase';
import { getServerLang } from '@/lib/serverLang';
import { absoluteUrl, getSiteUrl } from '@/lib/siteUrl';
import { getAiWorkSeoFromSanity } from '@/lib/sanity.aiPowered';
import { resolveWorkSeo } from '@/lib/seoFields.shared';
import { getCreativeWorkStructuredData, jsonLdString } from '@/lib/structuredData';

interface PageProps {
  params: Promise<{ slug: string }>;
}

export const revalidate = 60;

export async function generateStaticParams() {
  const works = await getAiPoweredWorks();
  return works
    .filter((w): w is typeof w & { slug: string } =>
      typeof w.slug === 'string' && w.slug.length > 0,
    )
    .map((w) => ({ slug: w.slug }));
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const work = (await getAiPoweredWorks()).find((w) => w.slug === slug);
  // 404 before any cookie read — see production/works/[slug]
  if (!work) notFound();

  // Optional per-work SEO (admin / Studio "SEO"); every empty field keeps today's value.
  const seo = await getAiWorkSeoFromSanity(work.id);
  const resolved = resolveWorkSeo(seo, {
    title: [work.brand, work.title].filter(Boolean).join(' — '),
    description: work.description || `${work.brand} · AI-powered work by f/2.8 Production`,
    image: work.imageSrc,
  });
  return {
    title: resolved.title,
    description: resolved.description,
    openGraph: {
      title: resolved.title,
      // Today og:description is the raw work description (may be empty)
      description: seo?.description?.trim() ? resolved.description : work.description,
      images: resolved.image ? [{ url: resolved.image }] : undefined,
      url: absoluteUrl(`/ai-powered/works/${slug}`),
    },
  };
}

export default async function AiPoweredWorkPage({ params }: PageProps) {
  const { slug } = await params;
  const works = await getAiPoweredWorks();
  const work = works.find((w) => w.slug === slug);
  if (!work) notFound();
  const lang = await getServerLang();

  const copy = await getPageCopy('aiPowered', lang);
  const { footerCta } = await getSiteContact(lang);
  const categoryLabels: Record<string, string> = {
    fullAi: copy.filters.fullAi,
    hybrid: copy.filters.hybrid,
  };
  const categoryLabel = categoryLabels[work.category] ?? work.category;


  const labels =
    lang === 'tr'
      ? {
          agency: 'Ajans',
          year: 'Yıl',
          type: 'Tür',
          tags: 'Etiketler',
          instagram: 'Instagram\'da gör',
          back: 'AI-Powered',
          prevProject: 'Önceki proje',
          nextProject: 'Sonraki proje',
          more: 'Diğer işler',
          allWorks: 'Tüm işler',
          delivery: 'Teslimat',
          images: (n: number) => `${n} görsel`,
          disciplineHybrid: 'AI üretim + fotoğraf çekimi',
          disciplineFullAi: 'Tamamen AI üretim',
          ctaAction: 'Proje başlat',
        }
      : {
          agency: 'Agency',
          year: 'Year',
          type: 'Type',
          tags: 'Tags',
          instagram: 'View on Instagram',
          back: 'AI-Powered',
          prevProject: 'Previous project',
          nextProject: 'Next project',
          more: 'More work',
          allWorks: 'All work',
          delivery: 'Delivery',
          images: (n: number) => `${n} image${n === 1 ? '' : 's'}`,
          disciplineHybrid: 'AI generation + photo shoot',
          disciplineFullAi: 'Fully AI-generated',
          ctaAction: 'Start a project',
        };

  const roleLabels =
    lang === 'tr'
      ? { PHOTOGRAPHER: 'Fotoğraf', RETOUCHER: 'Rötuş', AI_ARTIST: 'AI Artist' }
      : { PHOTOGRAPHER: 'Photo', RETOUCHER: 'Retouch', AI_ARTIST: 'AI Artist' };
  const roleLabel = (role: 'PHOTOGRAPHER' | 'RETOUCHER' | 'AI_ARTIST') => formatRoles([role], roleLabels);

  const credits = {
    photographers: work.credits?.photographers ?? [],
    aiArtists: work.credits?.aiArtists ?? [],
    retouchers: work.credits?.retouchers ?? [],
  };

  // The other works in AI grid order, starting after this one; the last hands over to the first
  const listed = works.filter((w) => w.slug && (w.slug === slug || w.imageSrc));
  const index = listed.findIndex((w) => w.slug === slug);
  const others = [...listed.slice(index + 1), ...listed.slice(0, index)];
  const sameCategory = new Set(
    others.filter((w) => w.category === work.category).map((w) => `/ai-powered/works/${w.slug}`),
  );

  /**
   * "Hibrit" on its own tells a brand nothing. Spell the mix out from data the
   * work already carries — the category plus whether a photographer is in the
   * credits — so the row reads as a discipline, not a CMS enum.
   */
  const disciplines =
    work.category === 'hybrid'
      ? labels.disciplineHybrid
      : credits.photographers.length
        ? labels.disciplineHybrid
        : labels.disciplineFullAi;
  const typeValue = `${categoryLabel} — ${disciplines}`;

  // Tags get their own .tag-list in the rail, so they are not repeated here
  const meta: CaseMetaItem[] = [
    ...(work.year ? [{ label: labels.year, value: String(work.year) }] : []),
    ...(work.agency ? [{ label: labels.agency, value: work.agency }] : []),
    { label: labels.type, value: typeValue },
    ...(work.images.length > 1 ? [{ label: labels.delivery, value: labels.images(work.images.length) }] : []),
    ...(credits.aiArtists.length
      ? [{ label: roleLabel('AI_ARTIST'), value: <CasePeople people={credits.aiArtists} /> }]
      : []),
    ...(credits.photographers.length
      ? [{ label: roleLabel('PHOTOGRAPHER'), value: <CasePeople people={credits.photographers} /> }]
      : []),
    ...(credits.retouchers.length
      ? [{ label: roleLabel('RETOUCHER'), value: <CasePeople people={credits.retouchers} /> }]
      : []),
  ];

  /** Internal metadata casing reads as a label; the brand is already above. */
  const brandKey = (work.brand ?? '').trim().toLocaleLowerCase('tr');
  const displayTags = (work.tags ?? [])
    .filter((tag) => tag.trim().toLocaleLowerCase('tr') !== brandKey)
    .map((tag) => toTagCase(tag, lang));

  const creativeWorkLd = getCreativeWorkStructuredData(getSiteUrl(), {
    url: absoluteUrl(`/ai-powered/works/${slug}`),
    name: [work.brand, work.title].filter(Boolean).join(' — '),
    description: work.description || undefined,
    images: work.images.map((img) => img.src),
    brand: work.brand || undefined,
    year: work.year || undefined,
    keywords: work.tags,
    creators: [...credits.aiArtists, ...credits.photographers, ...credits.retouchers].map((p) => p.fullName),
  });

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(creativeWorkLd) }} />
      <main className="min-h-screen bg-th-bg text-th-fg">
        <CaseLayout>
          <CaseRail
            back={{ href: '/ai-powered', label: labels.back }}
            eyebrow={work.title ? work.brand : undefined}
            title={work.title || work.brand}
            description={work.description || undefined}
            meta={meta}
            tags={displayTags}
          >
            {work.instagramUrl ? (
              <a
                href={work.instagramUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="g-link hover-line"
              >
                {labels.instagram} ↗
              </a>
            ) : null}
          </CaseRail>

          <AiWorkGalleryColumn
            workSlug={slug}
            images={work.images}
            imageAlt={work.imageAlt || `${work.brand} — ${work.title}`}
          />
        </CaseLayout>

        <CaseCta
          label={footerCta.label}
          heading={footerCta.heading}
          action={labels.ctaAction}
          href="/contact"
        />

        <CaseMore
          title={labels.more}
          all={{ href: '/ai-powered', label: labels.allWorks }}
          works={others.map((w) => ({
            href: `/ai-powered/works/${w.slug}`,
            src: w.imageSrc,
            alt: w.imageAlt || [w.brand, w.title].filter(Boolean).join(' — '),
            brand: w.brand,
            title: w.title || undefined,
          }))}
          rank={(w) => (sameCategory.has(w.href) ? 0 : 1)}
          labels={{ next: labels.nextProject, prev: labels.prevProject }}
        />
      </main>
      <Footer />
    </>
  );
}
