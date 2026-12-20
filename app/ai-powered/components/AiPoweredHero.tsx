"use client"

import { EditorialPageHero } from '@/components/EditorialPageHero';
import type { AiPoweredPageCopy } from '@/lib/pageCopy.types';
import type { Lang } from '@/lib/translations';

interface AiPoweredHeroProps {
  lang: Lang;
  copy: AiPoweredPageCopy;
  /** Cover of the first published work — the page opens on it. */
  backdrop?: { src: string; alt: string } | null;
}

export function AiPoweredHero({ lang, copy, backdrop }: AiPoweredHeroProps) {
  const heroCopy = {
    label: copy.sectionLabel,
    title: copy.heading,
    description: copy.description,
  };

  return (
    <EditorialPageHero page="aiPowered" lang={lang} heroCopy={heroCopy} backdrop={backdrop} />
  );
}
