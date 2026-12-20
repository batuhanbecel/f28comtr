import type { HomeSelectedWork } from '@/lib/homeV2.shared';

export interface HeroBackdrop {
  src: string;
  alt: string;
}

/**
 * The photograph a page opens on. Every index page is work-led, so three of
 * them picking `[0]` would show a brand the same frame three times; the offset
 * walks the selected list instead, and stays stable for a given page.
 */
export function workBackdrop(works: HomeSelectedWork[], offset = 0): HeroBackdrop | null {
  const withImage = works.filter((w) => w.imageSrc);
  if (withImage.length === 0) return null;
  const work = withImage[offset % withImage.length];
  return {
    src: work.imageSrc,
    alt: [work.workTitle, work.artistName].filter(Boolean).join(' — '),
  };
}
