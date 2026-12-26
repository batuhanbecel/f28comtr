import { crc32 } from 'node:zlib';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { ZIP_PART_SIZE, zipPartRange } from '@/lib/transfer/shared';
import { zipChunks, zipNames, zipSize } from '@/lib/transfer/zip';
import { readFile } from '@/lib/transfer/zipDownload';

const text = new TextEncoder();
const entry = (name: string, body: string) => ({
  name,
  size: text.encode(body).length,
  read: async function* () {
    const bytes = text.encode(body);
    yield bytes.slice(0, 3);
    yield bytes.slice(3);
  },
});

async function collect(chunks: AsyncIterable<Uint8Array>) {
  const parts: Uint8Array[] = [];
  for await (const c of chunks) parts.push(c);
  return Buffer.concat(parts);
}

describe('zip', () => {
  const entries = [entry('İkram şeker.txt', 'merhaba dünya'), entry('boş.txt', ''), entry('b.bin', 'x'.repeat(5000))];

  it.each([['plain', undefined], ['ZIP64', 10]])('writes a readable %s archive of the predicted size', async (_, limit) => {
    const zip = await collect(zipChunks(entries, new Date(2026, 11, 26, 17, 0), limit));
    expect(zip.length).toBe(zipSize(entries, limit));
    // Walk the central directory and check every record it points to.
    let at = zip.indexOf(Buffer.from('PK\x01\x02', 'latin1'));
    for (const e of entries) {
      const nameLength = zip.readUInt16LE(at + 28);
      const extra = zip.readUInt16LE(at + 30);
      expect(zip.subarray(at + 46, at + 46 + nameLength).toString()).toBe(e.name);
      const wide = zip.readUInt32LE(at + 24) === 0xffffffff;
      const size = wide ? Number(zip.readBigUInt64LE(at + 46 + nameLength + 4)) : zip.readUInt32LE(at + 24);
      const start = wide ? Number(zip.readBigUInt64LE(at + 46 + nameLength + 20)) : zip.readUInt32LE(at + 42);
      expect(size).toBe(e.size);
      expect(zip.readUInt32LE(start)).toBe(0x04034b50);
      const data = start + 30 + zip.readUInt16LE(start + 26) + zip.readUInt16LE(start + 28);
      expect(zip.readUInt32LE(at + 16)).toBe(crc32(zip.subarray(data, data + size)));
      at += 46 + nameLength + extra;
    }
  });

  it('refuses a file that came short', async () => {
    await expect(collect(zipChunks([{ ...entry('a', 'abcdef'), size: 9 }]))).rejects.toThrow('6 of 9');
  });

  it('keeps names unique and free of paths', () => {
    expect(zipNames(['a.jpg', 'A.jpg', '../x/b.jpg', '..'])).toEqual(['a.jpg', 'A (2).jpg', '.._x_b.jpg', '_']);
  });
});

describe('zipPartRange', () => {
  it('accepts one bounded range and cuts it to the file and the largest part', () => {
    expect(zipPartRange('bytes=0-99', 50)).toEqual({ from: 0, to: 49 });
    expect(zipPartRange('bytes=10-999999999999', 1e12)).toEqual({ from: 10, to: 9 + ZIP_PART_SIZE });
    for (const bad of [null, 'bytes=5-', 'bytes=-5', 'bytes=0-1,4-5', 'bytes=50-60', 'bytes=9-3']) expect(zipPartRange(bad, 50)).toBeNull();
  });
});

describe('readFile', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
  const file = { url: '/api/transfer/t/k', name: 'a.jpg', size: 6 };
  const headers = { 'content-type': 'image/jpeg' };

  it('continues where a dropped connection stopped, without counting twice', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 200 });
    const fetch = vi.fn().mockResolvedValueOnce(new Response('abc', { status: 206, headers })).mockResolvedValueOnce(new Response('def', { status: 206, headers }));
    vi.stubGlobal('fetch', fetch);
    expect((await collect(readFile(file, true, new AbortController().signal, () => undefined))).toString()).toBe('abcdef');
    expect(fetch.mock.calls[0][0]).toBe(`${file.url}?part=first`);
    expect(fetch.mock.calls[1][0]).toBe(`${file.url}?part=next`);
    expect(fetch.mock.calls[1][1].headers).toEqual({ Range: 'bytes=3-5' });
  });

  it('never puts a web page into the zip', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>', { headers: { 'content-type': 'text/html' } })));
    const failed = expect(collect(readFile(file, true, new AbortController().signal, () => undefined))).rejects.toThrow('a.jpg');
    await vi.advanceTimersByTimeAsync(60_000);
    await failed;
  });
});
