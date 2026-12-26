import 'server-only';

import sharp from 'sharp';

import { readFile, savedPreview, savePreview, thumbnail } from './drive';
import type { TransferFile } from './shared';

/**
 * Pictures of transferred files. Google makes most of them, but none for very
 * large photos; those are made here once and kept beside the file in Drive.
 */

type Source = Pick<TransferFile, 'name' | 'size' | 'mime' | 'driveId'>;
export interface Picture {
  data: Buffer;
  type: string;
}

/** Long edge of the picture we keep; the full-screen preview uses all of it. */
const EDGE = 2000;
const MAX_BYTES = 300 * 1024 * 1024;
const MAX_PIXELS = 1_000_000_000;
/** From here on Google may not make a picture, so it is prepared before anybody opens the link. */
const LARGE_BYTES = 40 * 1024 * 1024;

/** Formats sharp can read. PSD, RAW and the rest have only Google's picture. */
export function canMakePicture({ name, size, mime }: Pick<Source, 'name' | 'size' | 'mime'>): boolean {
  return size <= MAX_BYTES && (/^image\/(jpeg|png|webp|tiff|avif)$/.test(mime) || /\.(jpe?g|png|webp|tiff?|avif)$/i.test(name));
}

export function shrink(input: Buffer, edge: number): Promise<Buffer> {
  return sharp(input, { limitInputPixels: MAX_PIXELS })
    .rotate()
    .resize(edge, edge, { fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#fff' })
    .jpeg({ quality: 82 })
    .toBuffer();
}

/** One at a time: a large photo takes a few hundred MB of memory while it is read. */
let queue: Promise<unknown> = Promise.resolve();
const running = new Map<string, Promise<Buffer | null>>();

async function make(id: string): Promise<Buffer | null> {
  try {
    const saved = await savedPreview(id);
    if (saved) return saved;
    const jpeg = await shrink(await readFile(id), EDGE);
    await savePreview(id, jpeg).catch((e) => console.error('[transfer] preview not kept', e instanceof Error ? e.message : 'unknown'));
    return jpeg;
  } catch (e) {
    console.error('[transfer] preview failed', e instanceof Error ? e.message : 'unknown');
    return null;
  }
}

function ownPicture(id: string): Promise<Buffer | null> {
  const already = running.get(id);
  if (already) return already;
  const job = queue.then(() => make(id));
  queue = job;
  running.set(id, job);
  void job.finally(() => running.delete(id));
  return job;
}

/** A picture of the file, `edge` px on its long side at most; null when there is none. */
export async function filePicture(file: Source, edge: number): Promise<Picture | null> {
  if (!file.driveId) return null;
  try {
    const google = await thumbnail(file.driveId, edge);
    if (google) return { data: Buffer.from(await google.arrayBuffer()), type: google.headers.get('content-type') ?? 'image/jpeg' };
  } catch {
    // Falls through to our own.
  }
  if (!canMakePicture(file)) return null;
  const own = await ownPicture(file.driveId);
  if (!own) return null;
  return { data: edge < EDGE ? await shrink(own, edge) : own, type: 'image/jpeg' };
}

/** Right after an upload: makes the pictures Google will probably not make. */
export async function prepareLargePictures(files: readonly Source[]): Promise<void> {
  for (const f of files) {
    if (f.driveId && f.size >= LARGE_BYTES && canMakePicture(f)) await ownPicture(f.driveId);
  }
}
