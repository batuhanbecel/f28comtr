'use client';

import { useEffect, useState, type ReactNode } from 'react';

import Image from '@/components/Image';
import { coverImageSizesSplit } from '@/lib/imageSizes';
import type { TransferImage } from '@/lib/sanity.siteAssets';

const HOLD_MS = 8000;

/**
 * Full-screen photographs that cross-fade behind the page. Only the current one and the next
 * are ever requested, and a photograph is shown only once it has loaded.
 */
export function Backdrop({ slides, links, children }: { slides: TransferImage[]; links: ReactNode; children: ReactNode }) {
  const [active, setActive] = useState(0);
  const [loaded, setLoaded] = useState<ReadonlySet<number>>(new Set());
  const [broken, setBroken] = useState<ReadonlySet<number>>(new Set());

  let next = active;
  for (let step = 1; step < slides.length; step++) {
    const i = (active + step) % slides.length;
    if (!broken.has(i)) {
      next = i;
      break;
    }
  }
  const ready = next !== active && loaded.has(next);

  useEffect(() => {
    if (!ready || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let timer = 0;
    const wait = () => {
      timer = window.setTimeout(() => (document.hidden ? wait() : setActive(next)), HOLD_MS);
    };
    wait();
    return () => window.clearTimeout(timer);
  }, [ready, next]);

  const credit = slides[active]?.alt;
  const settled = loaded.has(active) || broken.has(active);
  return (
    <>
      <div className="tx__media">
        {slides.map((s, i) =>
          i === active || loaded.has(i) || (i === next && settled) ? (
            <div key={`${i}-${s.src}`} className="tx__slide" data-active={i === active || undefined} aria-hidden={i !== active}>
              <Image
                src={s.src}
                alt={i === active ? s.alt : ''}
                fill
                loading="eager"
                fetchPriority={i === 0 ? 'high' : 'low'}
                placeholder={i === 0 ? undefined : 'empty'}
                sizes={coverImageSizesSplit(s.src, 100, 100)}
                className="object-cover"
                style={{ objectPosition: s.position }}
                onLoad={() => setLoaded((v) => (v.has(i) ? v : new Set(v).add(i)))}
                onError={() => setBroken((v) => (v.has(i) ? v : new Set(v).add(i)))}
              />
            </div>
          ) : null,
        )}
        <div className="tx__scrim" />
      </div>
      {children}
      <div className="tx__corner">
        {credit ? (
          <p className="tx__credit" aria-hidden="true">
            {credit}
          </p>
        ) : null}
        {links}
      </div>
    </>
  );
}
