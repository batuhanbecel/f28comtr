/**
 * "Download all" as one zip, made in the visitor's browser: the files come
 * in short parts through /api/transfer (Google refuses reads by a page's script).
 * The zip is handed to public/transfer-zip-sw.js, which answers a normal
 * download with it, so it goes to disk as it arrives. Safari cannot do that; it gets the zip from
 * memory while it is small enough.
 */

import { ZIP_PART_SIZE } from './shared';
import { zipChunks, zipNames, zipSize } from './zip';

export interface ZipFile {
  url: string;
  name: string;
  size: number;
}

export type ZipResult = 'done' | 'cancelled' | 'unsupported';

const SCOPE = '/transfer-zip/';
const MEMORY_MAX = 1024 ** 3;
const RETRIES = 5;

/** One file's bytes. A dropped connection continues where it stopped. */
export async function* readFile(file: ZipFile, first: boolean, signal: AbortSignal, onBytes: (n: number) => void): AsyncGenerator<Uint8Array> {
  let at = 0;
  let failures = 0;
  while (at < file.size) {
    try {
      // The first part counts the download.
      const res = await fetch(`${file.url}?part=${first && at === 0 && failures === 0 ? 'first' : 'next'}`, {
        signal,
        cache: 'no-store',
        headers: { Range: `bytes=${at}-${Math.min(at + ZIP_PART_SIZE, file.size) - 1}` },
      });
      // Expired meanwhile: the gate answers with the transfer page, a 200.
      if (res.status !== 206 || !res.body) throw new Error(`${file.name}: ${res.status}`);
      const before = at;
      const reader = res.body.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          at += value.length;
          failures = 0;
          onBytes(value.length);
          yield value;
        }
      } finally {
        void reader.cancel().catch(() => undefined);
      }
      if (at === before) throw new Error(`${file.name}: empty part`);
    } catch (err) {
      if (signal.aborted || ++failures > RETRIES) throw err;
      await new Promise((r) => setTimeout(r, 1000 * 2 ** (failures - 1)));
    }
  }
}

async function activeWorker(): Promise<ServiceWorker> {
  const reg = await navigator.serviceWorker.register('/transfer-zip-sw.js', { scope: SCOPE });
  const worker = reg.installing ?? reg.waiting ?? reg.active;
  if (!worker) throw new Error('no worker');
  if (worker.state !== 'activated') {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('worker timeout')), 8000);
      worker.addEventListener('statechange', () => {
        if (worker.state !== 'activated') return;
        clearTimeout(timer);
        resolve();
      });
    });
  }
  return worker;
}

/** Gives the stream to the worker and opens the download. Rejects when the browser did not take it. */
async function handOver(worker: ServiceWorker, stream: ReadableStream<Uint8Array>, name: string, size: number): Promise<void> {
  const id = crypto.randomUUID();
  const { port1, port2 } = new MessageChannel();
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('download did not start')), 10_000);
    port1.onmessage = (e) => {
      if (e.data === 'ready') {
        const frame = document.createElement('iframe');
        frame.hidden = true;
        frame.src = SCOPE + id;
        document.body.append(frame);
        setTimeout(() => frame.remove(), 120_000);
      } else {
        clearTimeout(timer);
        resolve();
      }
    };
    worker.postMessage({ id, name, size, stream }, [stream, port2] as unknown as Transferable[]);
  });
}

/** Every browser on iOS is WebKit too. */
const isWebKit = () => navigator.vendor.startsWith('Apple');

/**
 * Resolves when the zip is complete, `unsupported` when this browser cannot
 * make one (then the caller downloads file by file), and rejects when a file failed.
 */
export async function downloadZip(files: ZipFile[], title: string, onProgress: (bytes: number) => void): Promise<ZipResult> {
  const names = zipNames(files.map((f) => f.name));
  const [name] = zipNames([`${title.replace(/\.[a-z0-9]{2,5}$/i, '').trim() || 'transfer'}.zip`]);
  const size = zipSize(files.map((f, i) => ({ name: names[i], size: f.size })));
  const streams = !isWebKit() && 'serviceWorker' in navigator;
  if (!streams && size > MEMORY_MAX) return 'unsupported';

  let worker: ServiceWorker | null = null;
  if (streams) {
    worker = await activeWorker().catch(() => null);
    if (!worker && size > MEMORY_MAX) return 'unsupported';
  }

  const abort = new AbortController();
  let sent = 0;
  let settle: (r: ZipResult) => void = () => undefined;
  let fail: (e: unknown) => void = () => undefined;
  const finished = new Promise<ZipResult>((resolve, reject) => {
    settle = resolve;
    fail = reject;
  });
  // Awaited below; without this an early failure would be reported as unhandled.
  finished.catch(() => undefined);

  const chunks = zipChunks(
    files.map((f, i) => ({
      name: names[i],
      size: f.size,
      read: () =>
        readFile(f, i === 0, abort.signal, (n) => {
          sent += n;
          onProgress(sent);
        }),
    })),
  );
  const stream = new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        try {
          const { done, value } = await chunks.next();
          if (done) {
            controller.close();
            settle('done');
          } else controller.enqueue(value);
        } catch (err) {
          controller.error(err);
          fail(err);
        }
      },
      cancel() {
        abort.abort();
        settle('cancelled');
      },
    },
    { highWaterMark: 0 },
  );

  const leaving = (e: BeforeUnloadEvent) => e.preventDefault();
  window.addEventListener('beforeunload', leaving);
  // Browsers stop an idle worker after about 30 seconds, in the middle of the download.
  const alive = worker ? setInterval(() => worker.postMessage('ping'), 10_000) : undefined;
  try {
    if (worker) {
      try {
        await handOver(worker, stream, name, size);
      } catch {
        abort.abort();
        return 'unsupported';
      }
      return await finished;
    }
    const blob = await new Response(stream as ReadableStream<Uint8Array<ArrayBuffer>>).blob();
    const url = URL.createObjectURL(new Blob([blob], { type: 'application/zip' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 120_000);
    return 'done';
  } finally {
    clearInterval(alive);
    window.removeEventListener('beforeunload', leaving);
  }
}
