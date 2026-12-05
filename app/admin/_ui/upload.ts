'use client';

/** Browser → /admin/api/upload with progress (XHR: fetch has no upload progress). */

export interface UploadedAsset {
  assetId: string;
  url: string;
  width: number | null;
  height: number | null;
}

/** Largest original the editor may pick; bigger files are downscaled in the browser first. */
export const MAX_UPLOAD_BYTES = 40 * 1024 * 1024;
/** Request body budget: Vercel Functions reject bodies over 4.5 MB, so files are shrunk to fit. */
export const UPLOAD_BODY_TARGET_BYTES = 4_000_000;
const MAX_LONG_EDGE = 6000;
export const UPLOAD_CONCURRENCY = 3;

/** Reason a file is refused before upload, or null when it is fine. */
export function rejectReason(file: File): string | null {
  if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') return `${file.name}: yalnızca görsel dosyaları yüklenebilir.`;
  if (file.size > MAX_UPLOAD_BYTES) return `${file.name}: 40 MB sınırını aşıyor.`;
  return null;
}

/** File name of the re-encoded JPEG: the extension is replaced; a name without one keeps its base ('photo' → 'photo.jpg'). */
export function shrunkName(name: string): string {
  const base = (typeof name === 'string' ? name : '').replace(/\.[^.]+$/, '').trim();
  return `${base || 'image'}.jpg`;
}

/** Next downscale factor after an encode that is still too large. */
export function nextScale(scale: number): number {
  return scale * 0.8;
}

function canvasToBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
}

/** Re-encode an oversized image as JPEG (long edge <= 6000px) until it fits the request body budget. */
async function shrinkToFit(file: File): Promise<File> {
  if (file.size <= UPLOAD_BODY_TARGET_BYTES) return file;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error(`${file.name}: görsel okunamadı veya 4 MB'tan büyük ve küçültülemedi.`);
  }
  try {
    let scale = Math.min(1, MAX_LONG_EDGE / Math.max(bitmap.width, bitmap.height));
    for (let attempt = 0; attempt < 6; attempt++) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) break;
      ctx.fillStyle = '#fff'; // JPEG has no alpha
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.92, 0.85, 0.78]) {
        const blob = await canvasToBlob(canvas, quality);
        if (blob && blob.size <= UPLOAD_BODY_TARGET_BYTES) {
          return new File([blob], shrunkName(file.name), { type: 'image/jpeg' });
        }
      }
      scale = nextScale(scale);
    }
  } finally {
    bitmap.close();
  }
  throw new Error(`${file.name}: dosya 4 MB sınırına küçültülemedi.`);
}

export async function uploadImageFile(source: File, onProgress?: (fraction: number) => void): Promise<UploadedAsset> {
  const file = await shrinkToFit(source);
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/admin/api/upload');
    xhr.responseType = 'json';
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(e.loaded / e.total);
    };
    xhr.onload = () => {
      const body = xhr.response as (Partial<UploadedAsset> & { error?: string }) | null;
      if (xhr.status >= 200 && xhr.status < 300 && body?.assetId && body.url) {
        resolve(body as UploadedAsset);
      } else if (xhr.status === 413) {
        reject(new Error(`${file.name}: dosya sunucunun kabul ettiği boyutu aşıyor.`));
      } else if (xhr.status === 401) {
        reject(new Error('Oturum süresi doldu — yeniden giriş yapın.'));
      } else {
        reject(new Error(body?.error ?? `${file.name}: yükleme başarısız (${xhr.status}).`));
      }
    };
    xhr.onerror = () => reject(new Error(`${file.name}: ağ hatası.`));
    const form = new FormData();
    form.append('file', file);
    xhr.send(form);
  });
}

/** Run `worker` over `items`, at most `limit` at a time. */
export async function runPool<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = new Array(items.length);
  let cursor = 0;
  const lanes = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const i = cursor++;
      try {
        results[i] = { status: 'fulfilled', value: await worker(items[i], i) };
      } catch (reason) {
        results[i] = { status: 'rejected', reason };
      }
    }
  });
  await Promise.all(lanes);
  return results;
}
