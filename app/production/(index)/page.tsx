import type { Metadata } from 'next';
import { Footer } from '@/components/Footer';
import { EditorialPageHero } from '@/components/EditorialPageHero';
import { HeroSnapBody } from '@/components/HeroSnapBody';
import { ProductionSnapContainer } from '@/components/ProductionSnapContainer';
import { getClientLogos, getSelectedWorks, getPageCopy, getProductionProjects } from '@/lib/cms';
import { LogoWall } from '@/components/gallery/LogoWall';
import { workBackdrop } from '@/lib/heroBackdrop';
import { getServerLang } from '@/lib/serverLang';
import { generatePageMetadata } from '@/lib/seo';
import { ProductionMarquee } from '../components/ProductionMarquee';
import { ProductionProjectsGrid } from '../components/ProductionProjectsGrid';
import { ProductionSections } from '../components/ProductionSections';

export async function generateMetadata(): Promise<Metadata> {
  return generatePageMetadata('production', '/production');
}

export const revalidate = 60;

export default async function ProductionPage() {
  const lang = await getServerLang();
  const [copy, selectedWorks, projects, clientLogos] = await Promise.all([
    getPageCopy('production', lang),
    getSelectedWorks(),
    getProductionProjects(),
    getClientLogos(),
  ]);

  const backdrop = workBackdrop(selectedWorks, 0);

  const heroCopy = {
    label: copy.sectionLabel,
    title: copy.heading,
    description: copy.description,
  };

  return (
    <ProductionSnapContainer>
      <EditorialPageHero page="production" lang={lang} heroCopy={heroCopy} backdrop={backdrop} />
      <HeroSnapBody className="bg-th-bg text-th-fg">
        {/* Brand proof within the first two screens */}
        <LogoWall logos={clientLogos} label={copy.sectionLabel} />
        {/* Work first: case studies (when published in Studio) and the roster's work, then services and process */}
        <ProductionProjectsGrid
          projects={projects}
          label={copy.projectsLabel}
          heading={copy.projectsHeading}
        />
        <ProductionMarquee items={selectedWorks} copy={copy} />
        <ProductionSections copy={copy} />
        <Footer />
      </HeroSnapBody>
    </ProductionSnapContainer>
  );
}
