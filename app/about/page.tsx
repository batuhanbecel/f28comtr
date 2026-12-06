import type { Metadata } from 'next';
import { getPartnerLogos, getClientLogos, getPhotographers, getPageCopy, getSelectedWorks } from '@/lib/cms';
import { ProductionMarquee } from '@/app/production/components/ProductionMarquee';
import { workBackdrop } from '@/lib/heroBackdrop';
import { getServerLang } from '@/lib/serverLang';
import { Footer } from '@/components/Footer';
import { EditorialPageHero } from '@/components/EditorialPageHero';
import { LocalizedAboutBrands } from '@/components/LocalizedAboutBrands';
import { AboutStats } from '@/components/AboutStats';
import { HeroSnapBody } from '@/components/HeroSnapBody';
import { ProductionSnapContainer } from '@/components/ProductionSnapContainer';
import { generatePageMetadata } from '@/lib/seo';
import { getAboutPageDoc } from '@/lib/sanity.aboutPage';
import { resolveAboutCopy } from '@/lib/aboutPage.shared';

export async function generateMetadata(): Promise<Metadata> {
  return generatePageMetadata('about', '/about');
}

export const revalidate = 60;

export default async function AboutPage() {
  const lang = await getServerLang();
  const [partnerLogos, clientLogos, photographers, productionCopy, selectedWorks, aboutDoc] = await Promise.all([
    getPartnerLogos(),
    getClientLogos(),
    getPhotographers(),
    getPageCopy('production', lang),
    getSelectedWorks(),
    getAboutPageDoc(),
  ]);
  // Studio "Hakkımızda Sayfası" fields; each empty one keeps today's text/number.
  const statsFallback = { stats: productionCopy.stats, statsValues: productionCopy.statsValues };
  const heroCopy = resolveAboutCopy(aboutDoc, lang, {
    production: statsFallback,
    photographerCount: photographers.length,
  }).hero;

  const backdrop = workBackdrop(selectedWorks, 1);

  return (
    <ProductionSnapContainer>
      <EditorialPageHero page="about" lang={lang} heroCopy={heroCopy} backdrop={backdrop} />

      <HeroSnapBody>
        {/* The work leads — the page would otherwise be text and logos only */}
        <ProductionMarquee items={selectedWorks} copy={productionCopy} />
        <AboutStats photographerCount={photographers.length} production={statsFallback} about={aboutDoc} />

        <LocalizedAboutBrands partnerLogos={partnerLogos} clientLogos={clientLogos} about={aboutDoc} />
        <Footer />
      </HeroSnapBody>
    </ProductionSnapContainer>
  );
}
