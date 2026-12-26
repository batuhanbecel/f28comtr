import { beforeEach, describe, expect, it, vi } from 'vitest';

const { sanityFetch } = vi.hoisted(() => ({ sanityFetch: vi.fn() }));
vi.mock('@/lib/sanity.fetch', () => ({ sanityFetch }));

import { getTransferImagesFromSanity } from '@/lib/sanity.siteAssets';

describe('getTransferImagesFromSanity', () => {
  beforeEach(() => sanityFetch.mockReset());

  it('is empty without the document or the field', async () => {
    sanityFetch.mockResolvedValue(null);
    expect(await getTransferImagesFromSanity()).toEqual([]);
  });

  it('skips missing assets and turns the hotspot into an object position', async () => {
    sanityFetch.mockResolvedValue([
      { src: 'https://cdn.sanity.io/a.jpg', alt: 'Ada · Marka', x: 0.25, y: 0.5 },
      { src: null, alt: null, x: null, y: null },
      { src: 'https://cdn.sanity.io/b.jpg', alt: null, x: null, y: null },
    ]);
    expect(await getTransferImagesFromSanity()).toEqual([
      { src: 'https://cdn.sanity.io/a.jpg', alt: 'Ada · Marka', position: '25% 50%' },
      { src: 'https://cdn.sanity.io/b.jpg', alt: '', position: undefined },
    ]);
  });
});
