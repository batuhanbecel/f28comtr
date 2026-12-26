import sharp from 'sharp';

/** The picture messaging apps show for a link. WhatsApp ignores images over about 600 KB. */
export const COVER = { width: 1200, height: 630 };
const GAP = 6;

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** One picture fills the frame, two stand side by side, three are one large and two small, four are two by two. */
export function coverBoxes(count: number): Box[] {
  const w = (COVER.width - GAP) / 2;
  const h = (COVER.height - GAP) / 2;
  const full = { left: 0, top: 0, width: COVER.width, height: COVER.height };
  if (count <= 1) return count === 1 ? [full] : [];
  const right = w + GAP;
  const low = h + GAP;
  const half = (left: number) => ({ left, top: 0, width: w, height: COVER.height });
  const quarter = (left: number, top: number) => ({ left, top, width: w, height: h });
  if (count === 2) return [half(0), half(right)];
  if (count === 3) return [half(0), quarter(right, 0), quarter(right, low)];
  return [quarter(0, 0), quarter(right, 0), quarter(0, low), quarter(right, low)];
}

export async function composeCover(pictures: Buffer[]): Promise<Buffer> {
  const boxes = coverBoxes(pictures.length);
  const tiles = await Promise.all(
    boxes.map(async (box, i) => ({
      input: await sharp(pictures[i]).rotate().resize(box.width, box.height, { fit: 'cover' }).flatten({ background: '#fff' }).toBuffer(),
      left: box.left,
      top: box.top,
    })),
  );
  return sharp({ create: { ...COVER, channels: 3, background: '#0a0a0a' } }).composite(tiles).jpeg({ quality: 78, mozjpeg: true }).toBuffer();
}
