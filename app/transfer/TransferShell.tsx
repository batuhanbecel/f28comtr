import type { ReactNode } from 'react';

import { F28LogoMark } from '@/components/F28LogoMark';
import { getContactInfo, getSelectedWorks } from '@/lib/cms';
import { sanityImageDimensions } from '@/lib/imageSizes';
import { getTransferImagesFromSanity, type TransferImage } from '@/lib/sanity.siteAssets';
import { absoluteUrl, getSiteUrl } from '@/lib/siteUrl';

import { Backdrop } from './Backdrop';
import './transfer.css';

const MAX_SLIDES = 10;

/** The photographs chosen in /admin/assets; without any, the wide selected works, starting with another one each day. */
async function backdrop(): Promise<TransferImage[]> {
  const chosen = await getTransferImagesFromSanity().catch(() => []);
  if (chosen.length > 0) return chosen;
  const works = await getSelectedWorks().catch(() => []);
  const wide = works.filter((w) => {
    const d = sanityImageDimensions(w.imageSrc);
    return d && d.w > d.h;
  });
  const pool = wide.length > 0 ? wide : works;
  const first = pool.length > 0 ? Math.floor(Date.now() / 86_400_000) % pool.length : 0;
  return [...pool.slice(first), ...pool.slice(0, first)]
    .slice(0, MAX_SLIDES)
    .map((w) => ({ src: w.imageSrc, alt: [w.artistName, w.workTitle].filter(Boolean).join(' · ') }));
}

/** Full-screen photograph with one solid card over it: the frame of every transfer page. `rail` is the team's left bar; `centered` puts the card in the middle (what clients see). */
export async function TransferShell({ lang, rail, bar, centered = false, children }: { lang: 'tr' | 'en'; rail?: ReactNode; bar?: ReactNode; centered?: boolean; children: ReactNode }) {
  const [slides, contact] = await Promise.all([backdrop(), getContactInfo(lang)]);
  const newTab = lang === 'tr' ? '(yeni sekmede açılır)' : '(opens in a new tab)';
  const links = (
    <>
      <a className="tx-square tx-square--text" href={absoluteUrl('/ai-powered/portfolio')} target="_blank" rel="noopener">
        {lang === 'tr' ? 'AI Portföy' : 'AI Portfolio'}
        <span className="sr-only"> {newTab}</span>
      </a>
      <a className="tx-square" href={contact.instagram} target="_blank" rel="noopener noreferrer" aria-label={`Instagram ${newTab}`}>
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <rect x="2.75" y="2.75" width="14.5" height="14.5" rx="4" />
          <circle cx="10" cy="10" r="3.4" />
          <circle cx="14.2" cy="5.8" r="0.95" fill="currentColor" stroke="none" />
        </svg>
      </a>
      <a className="tx-square" href={contact.linkedin} target="_blank" rel="noopener noreferrer" aria-label={`LinkedIn ${newTab}`}>
        <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
          <path d="M3 7.5h3V17H3zM4.5 3a1.7 1.7 0 1 1 0 3.4 1.7 1.7 0 0 1 0-3.4ZM8 7.5h2.85v1.3c.45-.8 1.45-1.55 2.95-1.55 3 0 3.7 1.9 3.7 4.5V17h-3v-4.7c0-1.15-.05-2.55-1.6-2.55-1.6 0-1.85 1.2-1.85 2.45V17H8z" />
        </svg>
      </a>
    </>
  );
  return (
    <main className="tx" lang={lang}>
      <Backdrop slides={slides} links={links}>
        <header className="tx__bar">
          <a href={getSiteUrl()} className="tx__logo" aria-label={lang === 'tr' ? 'f/2.8 ana sayfa' : 'f/2.8 home page'}>
            {/* The size of the site header's logo. */}
            <F28LogoMark className="h-8 md:h-10 w-auto" aria-hidden />
          </a>
          {bar ? <div className="tx__tools">{bar}</div> : null}
        </header>
        {rail}
        <section className={centered ? 'tx__panel tx__panel--center' : 'tx__panel'}>{children}</section>
      </Backdrop>
    </main>
  );
}
