'use client';

import { useEffect, useRef, type RefObject } from 'react';

interface Options {
  rootMargin?: string;
  threshold?: number;
  once?: boolean;
}

export function useScrollReveal<T extends HTMLElement>(
  options: Options = {},
): RefObject<T | null> {
  const ref = useRef<T | null>(null);
  // threshold is a share of the ELEMENT, so a section taller than ~8 viewports
  // could never reach 0.12 and stayed blank however far it scrolled past. 0
  // fires as soon as any of it crosses the line; rootMargin keeps the reveal
  // from starting at the very edge of the screen.
  const { rootMargin = '0px 0px -10% 0px', threshold = 0, once = true } = options;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    el.classList.add('scroll-reveal');

    const delay = el.dataset.revealDelay;
    if (delay) {
      el.style.transitionDelay = `${delay}s`;
    }

    const reveal = () => {
      el.classList.add('in-view');
      if (once) observer.unobserve(el);
    };

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          reveal();
        } else if (!once) {
          el.classList.remove('in-view');
        }
      },
      { rootMargin, threshold },
    );

    const syncIfAlreadyVisible = () => {
      const rect = el.getBoundingClientRect();
      const viewH = window.innerHeight || document.documentElement.clientHeight;
      if (rect.top < viewH && rect.bottom > 0) {
        reveal();
      }
    };

    observer.observe(el);
    syncIfAlreadyVisible();
    const raf = requestAnimationFrame(syncIfAlreadyVisible);

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [rootMargin, threshold, once]);

  return ref;
}
