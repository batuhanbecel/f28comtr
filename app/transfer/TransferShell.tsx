import type { ReactNode } from 'react';

import { F28LogoMark } from '@/components/F28LogoMark';
import Image from '@/components/Image';
import { getSelectedWorks } from '@/lib/cms';
import { coverImageSizesSplit, sanityImageDimensions } from '@/lib/imageSizes';
import { getSiteUrl } from '@/lib/siteUrl';

import './transfer.css';

/** One selected work a day fills the page; landscapes crop best on a desktop screen. */
async function backdrop() {
  const works = await getSelectedWorks().catch(() => []);
  const wide = works.filter((w) => {
    const d = sanityImageDimensions(w.imageSrc);
    return d && d.w > d.h;
  });
  const pool = wide.length > 0 ? wide : works;
  return pool.length > 0 ? pool[Math.floor(Date.now() / 86_400_000) % pool.length] : null;
}

/** Full-screen photograph with one solid panel over it: the frame of every transfer page. */
export async function TransferShell({ lang, bar, children }: { lang: 'tr' | 'en'; bar?: ReactNode; children: ReactNode }) {
  const work = await backdrop();
  const credit = work ? [work.artistName, work.workTitle].filter(Boolean).join(' · ') : '';
  return (
    <main className="tx" lang={lang}>
      <div className="tx__media">
        {work ? (
          <Image
            src={work.imageSrc}
            alt={credit}
            fill
            loading="eager"
            fetchPriority="high"
            sizes={coverImageSizesSplit(work.imageSrc, 34, 100)}
            className="object-cover"
          />
        ) : null}
        <div className="tx__scrim" />
      </div>
      <header className="tx__bar">
        <a href={getSiteUrl()} className="tx__logo" aria-label="f/2.8">
          <F28LogoMark height={30} aria-hidden />
        </a>
        {bar ? <div className="tx__tools">{bar}</div> : null}
      </header>
      <section className="tx__panel">{children}</section>
      {credit ? (
        <p className="tx__credit" aria-hidden="true">
          {credit}
        </p>
      ) : null}
    </main>
  );
}
