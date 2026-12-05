'use client';

import { useEffect, useState } from 'react';

/** Gallery image ids are `case-img-<n>` (see AiWorkGalleryColumn). */
const imageId = (i: number) => `case-img-${i}`;

interface CaseImageIndexProps {
  count: number;
  label: string;
}

/**
 * Mono image index (01 … N) for the case rail: highlights the image crossing
 * the middle of the viewport, scrolls to an image on click (instant when the
 * visitor prefers reduced motion).
 */
export function CaseImageIndex({ count, label }: CaseImageIndexProps) {
  const [active, setActive] = useState(0);

  useEffect(() => {
    const visible = new Map<number, number>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const i = Number((e.target as HTMLElement).dataset.caseImg);
          if (e.isIntersecting) visible.set(i, e.intersectionRatio);
          else visible.delete(i);
        }
        if (visible.size === 0) return;
        // Lowest index among the images in the middle band wins
        setActive(Math.min(...visible.keys()));
      },
      { rootMargin: '-45% 0px -45% 0px', threshold: [0, 0.01] },
    );
    for (let i = 0; i < count; i++) {
      const el = document.getElementById(imageId(i));
      if (el) {
        el.dataset.caseImg = String(i);
        io.observe(el);
      }
    }
    return () => io.disconnect();
  }, [count]);

  const go = (i: number) => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    document.getElementById(imageId(i))?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  };

  return (
    <nav aria-label={label} className="case-index">
      <ol>
        {Array.from({ length: count }, (_, i) => (
          <li key={i}>
            <button
              type="button"
              onClick={() => go(i)}
              aria-current={i === active ? 'true' : undefined}
              aria-label={`${label} ${i + 1}`}
              className="case-index__btn"
            >
              {String(i + 1).padStart(2, '0')}
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}
