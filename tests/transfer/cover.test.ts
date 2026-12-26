import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { composeCover, COVER, coverBoxes } from '@/lib/transfer/cover';

const picture = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: '#c33' } }).jpeg().toBuffer();

describe('link preview picture', () => {
  it.each([1, 2, 3, 4])('puts %i pictures inside the frame', async (n) => {
    const boxes = coverBoxes(n);
    expect(boxes).toHaveLength(n);
    for (const b of boxes) {
      expect(Object.values(b).every(Number.isInteger)).toBe(true);
      expect(b.left + b.width).toBeLessThanOrEqual(COVER.width);
      expect(b.top + b.height).toBeLessThanOrEqual(COVER.height);
    }
    const meta = await sharp(await composeCover(await Promise.all(Array.from({ length: n }, () => picture(400, 700))))).metadata();
    expect(meta).toMatchObject({ format: 'jpeg', ...COVER });
  });
});
