import { describe, expect, it, vi } from 'vitest';

import { CHUNK_BYTES, runPool, uploadFile, type SendChunk } from '@/lib/transfer/upload';

/** A blob of `size` without allocating it. */
const blob = (size: number) => ({ size, slice: (a: number, b: number) => ({ size: b - a }) }) as unknown as Blob;
const signal = () => new AbortController().signal;

function setup(statuses: number[]) {
  const ranges: string[] = [];
  const send: SendChunk = async (_uri, _blob, range) => {
    ranges.push(range);
    return statuses.shift() ?? 200;
  };
  return { ranges, options: { send, retryMs: 0 } };
}

describe('uploadFile', () => {
  it('sends chunks in order; every chunk but the last is a multiple of 256 KiB', async () => {
    const size = CHUNK_BYTES + 5;
    const { ranges, options } = setup([308, 200]);
    const progress = vi.fn();
    await uploadFile(blob(size), { start: async () => 'u', check: vi.fn() }, progress, signal(), options);
    expect(CHUNK_BYTES % (256 * 1024)).toBe(0);
    expect(ranges).toEqual([`bytes 0-${CHUNK_BYTES - 1}/${size}`, `bytes ${CHUNK_BYTES}-${size - 1}/${size}`]);
    expect(progress).toHaveBeenLastCalledWith(size);
  });

  it('continues from the byte Drive reports after a dropped connection', async () => {
    const { ranges, options } = setup([0, 200]);
    const check = vi.fn(async () => ({ state: 'partial' as const, next: 40 }));
    await uploadFile(blob(100), { start: async () => 'u', check }, vi.fn(), signal(), options);
    expect(ranges).toEqual(['bytes 0-99/100', 'bytes 40-99/100']);
  });

  it('accepts a file that finished although the answer was lost', async () => {
    const { ranges, options } = setup([0]);
    await uploadFile(blob(100), { start: async () => 'u', check: async () => ({ state: 'done' }) }, vi.fn(), signal(), options);
    expect(ranges).toHaveLength(1);
  });

  it('opens a new session when the old one is gone', async () => {
    const { ranges, options } = setup([404, 200]);
    const start = vi.fn(async () => 'u');
    await uploadFile(blob(100), { start, check: async () => ({ state: 'gone' }) }, vi.fn(), signal(), options);
    expect(start).toHaveBeenCalledTimes(2);
    expect(ranges[1]).toBe('bytes 0-99/100');
  });

  it('gives up after repeated failures and stops at once when cancelled', async () => {
    const failing = { start: async () => Promise.reject(new Error('Google Drive alanı dolu.')), check: vi.fn() };
    await expect(uploadFile(blob(1), failing, vi.fn(), signal(), { retryMs: 0 })).rejects.toThrow('alanı dolu');
    const controller = new AbortController();
    controller.abort();
    const start = vi.fn();
    await expect(uploadFile(blob(1), { start, check: vi.fn() }, vi.fn(), controller.signal)).rejects.toThrow();
    expect(start).not.toHaveBeenCalled();
  });
});

it('runPool never exceeds its limit', async () => {
  let active = 0;
  let peak = 0;
  const seen: number[] = [];
  await runPool([1, 2, 3, 4, 5], 2, async (n) => {
    peak = Math.max(peak, ++active);
    await Promise.resolve();
    seen.push(n);
    active -= 1;
  });
  expect(peak).toBe(2);
  expect(seen).toEqual([1, 2, 3, 4, 5]);
});
