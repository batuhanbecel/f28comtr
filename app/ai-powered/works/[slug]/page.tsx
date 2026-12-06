import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { AiWorkGalleryColumn } from '@/app/ai-powered/components/AiWorkGalleryColumn';
import { CaseLayout, CasePeople, CaseRail, NextWork, type CaseMetaItem } from '@/components/CaseStudy';
import { WorkStrip } from '@/components/gallery/WorkStrip';
import { formatRoles } from '@/lib/artistRoles';
import { Footer } from '@/components/Footer';
import { getAiPoweredWorks, getPageCopy } from '@/lib/cms';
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
          projectNav: 'Çalışmalar arası gezinme',
          more: 'Diğer işler',
          moreLabel: 'Seçki',
          imageIndex: 'Görsel',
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
          projectNav: 'Work navigation',
          more: 'More work',
          moreLabel: 'Selection',
          imageIndex: 'Image',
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

  // Neighbours in the AI grid order; the last work hands over to the first
  const listed = works.filter((w) => w.slug);
  const index = listed.findIndex((w) => w.slug === slug);
  const prev = index > 0 ? listed[index - 1] : null;
  const next = listed.length > 1 ? listed[(index + 1) % listed.length] : null;

  // Tags get their own .tag-list in the rail, so they are not repeated here
  const meta: CaseMetaItem[] = [
    ...(work.year ? [{ label: labels.year, value: String(work.year) }] : []),
    ...(work.agency ? [{ label: labels.agency, value: work.agency }] : []),
    { label: labels.type, value: categoryLabel },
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

  // Up to 6 other works, same category first
  const others = listed
    .filter((w) => w.slug !== slug && w.imageSrc)
    .sort((a, b) => Number(b.category === work.category) - Number(a.category === work.category))
    .slice(0, 6)
    .map((w) => ({
      href: `/ai-powered/works/${w.slug}`,
      src: w.imageSrc,
      alt: w.imageAlt || `${w.brand} — ${w.title}`,
      title: w.title || w.brand,
      meta: w.title ? w.brand : undefined,
    }));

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
            tags={work.tags}
            imageCount={work.images.length}
            imageIndexLabel={labels.imageIndex}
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

        <WorkStrip
          id="more-work"
          label={labels.moreLabel}
          title={labels.more}
          items={others}
          size="compact"
        />

        {next?.imageSrc ? (
          <NextWork
            ariaLabel={labels.projectNav}
            prev={
              prev
                ? { href: `/ai-powered/works/${prev.slug}`, label: labels.prevProject, title: prev.title || prev.brand }
                : null
            }
            next={{
              href: `/ai-powered/works/${next.slug}`,
              label: labels.nextProject,
              title: next.title ? `${next.brand} — ${next.title}` : next.brand,
              imageSrc: next.imageSrc,
              imageAlt: next.imageAlt,
            }}
          />
        ) : null}
      </main>
      <Footer />
    </>
  );
}
