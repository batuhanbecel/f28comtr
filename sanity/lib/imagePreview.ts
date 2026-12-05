import { createImageUrlBuilder } from '@sanity/image-url';
import type { SanityImageSource } from '@sanity/image-url';

import { dataset, projectId } from '../env';

// One builder for the whole Studio — it is stateless, creating it per call was wasted work.
const builder = createImageUrlBuilder({ projectId, dataset });

/** Device pixel ratio, capped at 2: a 3x thumbnail is bytes the editor never sees. */
function pixelRatio(): number {
  if (typeof window === 'undefined') return 1;
  return Math.min(2, Math.max(1, Math.round(window.devicePixelRatio || 1)));
}

/**
 * Small CDN thumbnail for Studio grids and lists. `width`/`height` are CSS
 * pixels; the URL asks for `dpr`-times that, cropped and in the best format
 * the browser supports (webp/avif) — never the multi-megapixel original.
 */
export function imagePreviewUrl(
  source: SanityImageSource | undefined,
  width = 360,
  height = 240,
): string | null {
  if (!source) return null;
  try {
    const dpr = pixelRatio();
    return builder
      .image(source)
      .width(Math.round(width * dpr))
      .height(Math.round(height * dpr))
      .fit('crop')
      .auto('format')
      .quality(72)
      .url();
  } catch {
    return null;
  }
}
