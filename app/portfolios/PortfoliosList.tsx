'use client';

import type { Photographer } from '@/lib/data';
import type { Lang } from '@/lib/translations';
import { Footer } from '@/components/Footer';
import { EditorialPageHero } from '@/components/EditorialPageHero';
import { ProductionSnapContainer } from '@/components/ProductionSnapContainer';
import { ArtistGrid } from '@/components/gallery/ArtistGrid';

/** /portfolios — page header, then the edge-to-edge portrait grid. */
export function PortfoliosList({ photographers, lang }: { photographers: Photographer[]; lang: Lang }) {
  // The index opens on the roster's own work, like every other index page.
  const lead = photographers.find((p) => p.preview);
  const backdrop = lead ? { src: lead.preview, alt: lead.name } : null;

  return (
    <ProductionSnapContainer>
      <EditorialPageHero page="portfolios" lang={lang} backdrop={backdrop} />
      <ArtistGrid photographers={photographers} />
      <Footer />
    </ProductionSnapContainer>
  );
}
