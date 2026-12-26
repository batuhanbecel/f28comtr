/**
 * Browser side of a Drive resumable upload: sends a file in chunks straight
 * to Google and picks up after a dropped connection. The position is asked
 * from our server, because Google does not expose `Range` to browsers.
 */

/** Must be a multiple of 256 KiB (Drive's rule for every chunk but the last). */
export const CHUNK_BYTES = 32 * 1024 * 1024;
const MAX_FAILURES = 8;

export type RemoteState = { state: 'done' } | { state: 'partial'; next: number } | { state: 'gone' };

export interface UploadApi {
  start(): Promise<string>;
  check(uri: string): Promise<RemoteState>;
}

export type SendChunk = (uri: string, blob: Blob, range: string, onSent: (bytes: number) => void, signal: AbortSignal) => Promise<number>;

/** PUTs one chunk with progress (fetch has no upload progress). Resolves with the status; 0 = network failure. */
export const sendChunk: SendChunk = (uri, blob, range, onSent, signal) =>
  new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const xhr = new XMLHttpRequest();
    const abort = () => xhr.abort();
    const settle = (fn: () => void) => () => {
      signal.removeEventListener('abort', abort);
      fn();
    };
    xhr.open('PUT', uri);
    xhr.setRequestHeader('Content-Range', range);
    xhr.upload.onprogress = (e) => onSent(e.loaded);
    xhr.onload = settle(() => resolve(xhr.status));
    xhr.onerror = settle(() => resolve(0));
    xhr.onabort = settle(() => reject(signal.reason));
    signal.addEventListener('abort', abort);
    xhr.send(blob);
  });

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, ms);
    signal.addEventListener('abort', abort, { once: true });
  });

export async function uploadFile(
  file: Blob,
  api: UploadApi,
  onProgress: (sent: number) => void,
  signal: AbortSignal,
  { send = sendChunk, retryMs = 1000 }: { send?: SendChunk; retryMs?: number } = {},
): Promise<void> {
  let uri: string | null = null;
  let offset = 0;
  let failures = 0;

  for (;;) {
    signal.throwIfAborted();
    try {
      uri ??= await api.start();
      const end = Math.min(offset + CHUNK_BYTES, file.size);
      const from = offset;
      const status = await send(uri, file.slice(from, end), `bytes ${from}-${end - 1}/${file.size}`, (n) => onProgress(from + n), signal);
      if (status === 200 || status === 201) {
        onProgress(file.size);
        return;
      }
      if (status === 308 && end < file.size) {
        offset = end;
        failures = 0;
        continue;
      }
      throw new Error(`upload ${status}`);
    } catch (err) {
      signal.throwIfAborted();
      failures += 1;
      if (failures > MAX_FAILURES) throw err;
      await wait(Math.min(retryMs * 2 ** (failures - 1), 30_000), signal);
      if (!uri) continue;
      const remote = await api.check(uri).catch(() => null);
      if (remote?.state === 'done') {
        onProgress(file.size);
        return;
      }
      if (remote?.state === 'gone') {
        uri = null;
        offset = 0;
      } else if (remote?.state === 'partial') {
        offset = remote.next;
      }
      onProgress(offset);
    }
  }
}

/** Runs `job` over `items`, at most `limit` at a time; the first failure rejects. */
export async function runPool<T>(items: readonly T[], limit: number, job: (item: T, index: number) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      await job(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}
