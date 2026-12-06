'use client';

import { useLanguage } from '@/context/LanguageContext';
import { BlockHead } from '@/components/gallery/BlockHead';
import { LogoWall } from '@/components/gallery/LogoWall';
import { resolveAboutBrands, type AboutPageDoc } from '@/lib/aboutPage.shared';

interface LocalizedAboutBrandsProps {
  partnerLogos: string[];
  clientLogos: string[];
  /** Studio "Hakkımızda Sayfası" (both languages); empty fields keep today's labels. */
  about?: AboutPageDoc | null;
}

/** Clients and partner agencies — the same hairline logo wall as the home page. */
export function LocalizedAboutBrands({ partnerLogos, clientLogos, about }: LocalizedAboutBrandsProps) {
  const { lang } = useLanguage();
  const copy = resolveAboutBrands(about, lang);

  return (
    <>
      {clientLogos.length > 0 ? (
        <section className="g-section g-section--flush" aria-labelledby="about-clients-title">
          <BlockHead
            id="about-clients-title"
            label={copy.clientsLabel}
            title={copy.clientsHeading}
            actions={<span className="mono-label">{String(clientLogos.length).padStart(2, '0')}</span>}
          />
          <LogoWall logos={clientLogos} label={copy.clientsHeading} />
        </section>
      ) : null}

      {partnerLogos.length > 0 ? (
        <section className="g-section g-section--flush" aria-labelledby="about-partners-title">
          <BlockHead
            id="about-partners-title"
            label={copy.partnersLabel}
            title={copy.partnersHeading}
            actions={<span className="mono-label">{String(partnerLogos.length).padStart(2, '0')}</span>}
          />
          <LogoWall logos={partnerLogos} label={copy.partnersHeading} />
        </section>
      ) : null}
    </>
  );
}
