import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { AiWorkGalleryColumn } from '@/app/ai-powered/components/AiWorkGalleryColumn';
import { CaseLayout, CasePeople, CaseRail, type CaseMetaItem } from '@/components/CaseStudy';
import { Footer } from '@/components/Footer';
import Image from '@/components/Image';
import { MasonryGrid } from '@/components/MasonryGrid';
import { PhotographerHeroHeader } from '@/components/PhotographerHeroHeader';
import { formatRoles } from '@/lib/artistRoles';
import { shouldSkipOptimization } from '@/lib/blob';
import { getPageCopy } from '@/lib/cms';
import { coverImageSizesSplit } from '@/lib/imageSizes';
import { getServerLang } from '@/lib/serverLang';
import type { Lang } from '@/lib/translations';

import { loadSharePreview, type SharePreview } from './loadPreview';
import { productionDescription } from './mappers';

/**
 * Client preview of ONE document's draft, opened from a share link
 * (`admin.share.<uuid>`, created in the panel by ShareLinkButton). No login,
 * no draft mode: the token is resolved server-side and only the linked
 * document is read. Unknown, expired or revoked tokens are a 404. Rendered
 * per request (dynamic → `Cache-Control: private, no-store`), never indexed.
 */

export const dynamic = 'force-dynamic';

interface PageProps {
  params: Promise<{ token: string }>;
}

const COPY: Record<Lang, Record<string, string>> = {
  tr: {
    title: 'Önizleme',
    banner: 'Önizleme — henüz yayında değil',
    publishedBanner: 'Önizleme',
    until: 'Bağlantı şu tarihe kadar geçerli:',
    noImages: 'Bu içerikte henüz görsel yok.',
    agency: 'Ajans',
    year: 'Yıl',
    type: 'Tür',
    client: 'Müşteri',
    instagram: "Instagram'da gör",
    image: 'Görsel',
    photographers: 'Fotoğraf',
    retouchers: 'Rötuş',
    untitled: 'Başlıksız',
  },
  en: {
    title: 'Preview',
    banner: 'Preview — not published yet',
    publishedBanner: 'Preview',
    until: 'Link valid until',
    noImages: 'No images yet.',
    agency: 'Agency',
    year: 'Year',
    type: 'Type',
    client: 'Client',
    instagram: 'View on Instagram',
    image: 'Image',
    photographers: 'Photography',
    retouchers: 'Retouch',
    untitled: 'Untitled',
  },
};

const ROLE_LABELS: Record<Lang, Record<'PHOTOGRAPHER' | 'RETOUCHER' | 'AI_ARTIST', string>> = {
  tr: { PHOTOGRAPHER: 'Fotoğraf', RETOUCHER: 'Rötuş', AI_ARTIST: 'AI Artist' },
  en: { PHOTOGRAPHER: 'Photo', RETOUCHER: 'Retouch', AI_ARTIST: 'AI Artist' },
};

const NOINDEX: Metadata['robots'] = {
  index: false,
  follow: false,
  nocache: true,
  googleBot: { index: false, follow: false, noimageindex: true },
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { token } = await params;
  const preview = await loadSharePreview(token);
  if (!preview) notFound();
  const lang = await getServerLang();
  return {
    // No document title: link unfurlers (WhatsApp, Slack) would show unpublished work.
    title: COPY[lang].title,
    robots: NOINDEX,
    referrer: 'no-referrer',
    alternates: { canonical: null },
    openGraph: null,
  };
}

function formatUntil(iso: string, lang: Lang): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  return new Intl.DateTimeFormat(lang === 'tr' ? 'tr-TR' : 'en-GB', {
    timeZone: 'Europe/Istanbul',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(t);
}

/** Hairline bar pinned to the bottom edge: says this is a preview and until when the link works. */
function PreviewBar({ preview, lang }: { preview: SharePreview; lang: Lang }) {
  const c = COPY[lang];
  return (
    <div
      role="note"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-th-fg/10 bg-th-bg/90 text-th-fg backdrop-blur-md"
    >
      <p className="g-inner flex min-h-[44px] flex-wrap items-center gap-x-4 gap-y-1 py-2 font-mono text-xs uppercase tracking-[0.08em]">
        <span>{preview.isDraft ? c.banner : c.publishedBanner}</span>
        <span className="text-th-fg/62">
          {c.until} {formatUntil(preview.expiresAt, lang)}
        </span>
      </p>
    </div>
  );
}

function NoImages({ lang }: { lang: Lang }) {
  return <p className="body-text text-muted-body g-inner py-24">{COPY[lang].noImages}</p>;
}

async function AiWorkView({ preview, lang }: { preview: Extract<SharePreview, { type: 'aiWork' }>; lang: Lang }) {
  const work = preview.doc;
  const c = COPY[lang];
  const copy = await getPageCopy('aiPowered', lang);
  const categoryLabels: Record<string, string> = { fullAi: copy.filters.fullAi, hybrid: copy.filters.hybrid };
  const roleLabel = (role: 'PHOTOGRAPHER' | 'RETOUCHER' | 'AI_ARTIST') => formatRoles([role], ROLE_LABELS[lang]);
  const { photographers, aiArtists, retouchers } = work.credits;

  const meta: CaseMetaItem[] = [
    ...(work.year ? [{ label: c.year, value: String(work.year) }] : []),
    ...(work.agency ? [{ label: c.agency, value: work.agency }] : []),
    { label: c.type, value: categoryLabels[work.category] ?? work.category },
    ...(aiArtists.length ? [{ label: roleLabel('AI_ARTIST'), value: <CasePeople people={aiArtists} /> }] : []),
    ...(photographers.length ? [{ label: roleLabel('PHOTOGRAPHER'), value: <CasePeople people={photographers} /> }] : []),
    ...(retouchers.length ? [{ label: roleLabel('RETOUCHER'), value: <CasePeople people={retouchers} /> }] : []),
  ];

  return (
    <CaseLayout>
      <CaseRail
        back={{ href: '/ai-powered', label: 'AI-Powered' }}
        eyebrow={work.title ? work.brand : undefined}
        title={work.title || work.brand || c.untitled}
        description={work.description || undefined}
        meta={meta}
        tags={work.tags}
        imageCount={work.images.length}
        imageIndexLabel={c.image}
      >
        {work.instagramUrl ? (
          <a href={work.instagramUrl} target="_blank" rel="noopener noreferrer" className="g-link hover-line">
            {c.instagram} ↗
          </a>
        ) : null}
      </CaseRail>
      {work.images.length > 0 ? (
        <AiWorkGalleryColumn workSlug={`preview-${work.slug}`} images={work.images} imageAlt={work.imageAlt} />
      ) : (
        <NoImages lang={lang} />
      )}
    </CaseLayout>
  );
}

function ProductionView({ preview, lang }: { preview: Extract<SharePreview, { type: 'productionProject' }>; lang: Lang }) {
  const project = preview.doc;
  const c = COPY[lang];
  const description = productionDescription(project, lang);
  const meta: CaseMetaItem[] = [
    ...(project.agency ? [{ label: c.agency, value: project.agency }] : []),
    ...(project.year ? [{ label: c.year, value: String(project.year) }] : []),
    ...(project.photographers.length ? [{ label: c.photographers, value: <CasePeople people={project.photographers} /> }] : []),
    ...(project.retouchers.length ? [{ label: c.retouchers, value: <CasePeople people={project.retouchers} /> }] : []),
  ];

  return (
    <CaseLayout>
      <CaseRail
        back={{ href: '/production', label: lang === 'tr' ? 'Prodüksiyon' : 'Production' }}
        eyebrow={project.brand || undefined}
        title={project.title || project.brand || c.untitled}
        description={description || undefined}
        meta={meta}
        imageCount={project.images.length}
        imageIndexLabel={c.image}
      />
      {project.images.length > 0 ? (
        <AiWorkGalleryColumn
          workSlug={`preview-${project.slug}`}
          images={project.images}
          imageAlt={project.imageAlt}
          transitionPrefix="production-project"
        />
      ) : (
        <NoImages lang={lang} />
      )}
    </CaseLayout>
  );
}

/** Artist page without the download button and the credited-works strip (those read other documents). */
function PhotographerView({ preview, lang }: { preview: Extract<SharePreview, { type: 'photographer' }>; lang: Lang }) {
  const artist = preview.doc;
  const name = artist.fullName || COPY[lang].untitled;
  return (
    <>
      <section className="relative flex h-[80vh] w-full items-end justify-center overflow-hidden pb-16 md:h-[100svh] md:pb-24">
        {artist.preview ? (
          <Image
            src={artist.preview}
            alt={name}
            fill
            className="object-cover"
            loading="eager"
            fetchPriority="high"
            sizes={coverImageSizesSplit(artist.preview, 80)}
            quality={90}
            unoptimized={shouldSkipOptimization(artist.preview)}
          />
        ) : null}
        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/15 via-35% to-transparent to-60%" aria-hidden />
        <div className="absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-black/35 to-transparent" aria-hidden />
        <div
          className="relative z-10 g-inner w-full text-th-fg"
          style={{ '--c-fg': '255 255 255', '--c-bg': '0 0 0' } as React.CSSProperties}
        >
          <PhotographerHeroHeader name={name} roles={artist.roles} />
        </div>
      </section>
      <section className="pb-12 pt-6">
        {artist.images.length > 0 ? <MasonryGrid images={artist.images} photographerName={name} /> : <NoImages lang={lang} />}
      </section>
    </>
  );
}

export default async function SharedPreviewPage({ params }: PageProps) {
  const { token } = await params;
  const preview = await loadSharePreview(token);
  if (!preview) notFound();
  const lang = await getServerLang();

  return (
    <>
      <main className="min-h-screen bg-th-bg pb-16 text-th-fg">
        {preview.type === 'aiWork' ? (
          <AiWorkView preview={preview} lang={lang} />
        ) : preview.type === 'productionProject' ? (
          <ProductionView preview={preview} lang={lang} />
        ) : (
          <PhotographerView preview={preview} lang={lang} />
        )}
      </main>
      <Footer />
      <PreviewBar preview={preview} lang={lang} />
    </>
  );
}
