/**
 * Writes a zip while it is being downloaded: stored (photos and video do not
 * shrink), sizes known up front, CRC after each file, ZIP64 above 4 GB.
 * Nothing is kept in memory, so its size does not matter.
 */

export interface ZipEntry {
  name: string;
  size: number;
  /** The file's bytes; must add up to `size`. */
  read: () => AsyncIterable<Uint8Array>;
}

const LIMIT = 0xffffffff;
const encoder = new TextEncoder();

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  return c;
});

function crc32(bytes: Uint8Array, crc: number): number {
  let c = ~crc;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
}

/** Little-endian record from [byte width, value] pairs. */
function record(...fields: [2 | 4 | 8, number][]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(fields.reduce((n, [w]) => n + w, 0));
  const view = new DataView(out.buffer);
  let at = 0;
  for (const [width, value] of fields) {
    if (width === 2) view.setUint16(at, value, true);
    else if (width === 4) view.setUint32(at, value, true);
    else view.setBigUint64(at, BigInt(value), true);
    at += width;
  }
  return out;
}

/** No folders inside the zip, no characters Windows refuses, and no name twice. */
export function zipNames(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((raw) => {
    const clean = raw.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+$/, '_') || '_';
    const dot = clean.lastIndexOf('.');
    const [stem, ext] = dot > 0 ? [clean.slice(0, dot), clean.slice(dot)] : [clean, ''];
    let name = clean;
    for (let i = 2; used.has(name.toLowerCase()); i++) name = `${stem} (${i})${ext}`;
    used.add(name.toLowerCase());
    return name;
  });
}

function dosTime(d: Date): [number, number] {
  return [
    (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    ((Math.max(d.getFullYear(), 1980) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  ];
}

/** Exact size of the finished zip. `limit` is lowered only in tests, to reach the ZIP64 records with small files. */
export function zipSize(entries: Pick<ZipEntry, 'name' | 'size'>[], limit = LIMIT): number {
  let offset = 0;
  let central = 0;
  for (const e of entries) {
    const name = encoder.encode(e.name).length;
    const big = e.size >= limit;
    central += 46 + name + (big || offset >= limit ? 28 : 0);
    offset += 30 + name + (big ? 20 : 0) + e.size + (big ? 24 : 16);
  }
  const zip64 = entries.length >= 0xffff || offset >= limit || central >= limit;
  return offset + central + (zip64 ? 76 : 0) + 22;
}

export async function* zipChunks(entries: ZipEntry[], now = new Date(), limit = LIMIT): AsyncGenerator<Uint8Array> {
  const [time, date] = dosTime(now);
  const FLAGS = 0x0808; // CRC follows the data, names are UTF-8
  const directory: Uint8Array[] = [];
  let offset = 0;

  for (const e of entries) {
    const name = encoder.encode(e.name);
    const big = e.size >= limit;
    const start = offset;
    yield record([4, 0x04034b50], [2, big ? 45 : 20], [2, FLAGS], [2, 0], [2, time], [2, date], [4, 0], [4, big ? LIMIT : 0], [4, big ? LIMIT : 0], [2, name.length], [2, big ? 20 : 0]);
    yield name;
    if (big) yield record([2, 1], [2, 16], [8, e.size], [8, e.size]);

    let crc = 0;
    let read = 0;
    for await (const chunk of e.read()) {
      crc = crc32(chunk, crc);
      read += chunk.length;
      yield chunk;
    }
    if (read !== e.size) throw new Error(`${e.name}: ${read} of ${e.size} bytes`);

    const width = big ? 8 : 4;
    yield record([4, 0x08074b50], [4, crc], [width, e.size], [width, e.size]);
    offset += 30 + name.length + (big ? 20 : 0) + e.size + (big ? 24 : 16);

    const wide = big || start >= limit;
    const size = wide ? LIMIT : e.size;
    directory.push(
      record([4, 0x02014b50], [2, wide ? 45 : 20], [2, wide ? 45 : 20], [2, FLAGS], [2, 0], [2, time], [2, date], [4, crc], [4, size], [4, size], [2, name.length], [2, wide ? 28 : 0], [2, 0], [2, 0], [2, 0], [4, 0], [4, wide ? LIMIT : start]),
      name,
    );
    if (wide) directory.push(record([2, 1], [2, 24], [8, e.size], [8, e.size], [8, start]));
  }

  yield* directory;
  const central = directory.reduce((n, part) => n + part.length, 0);
  const zip64 = entries.length >= 0xffff || offset >= limit || central >= limit;
  const count = entries.length;
  if (zip64) {
    yield record([4, 0x06064b50], [8, 44], [2, 45], [2, 45], [4, 0], [4, 0], [8, count], [8, count], [8, central], [8, offset]);
    yield record([4, 0x07064b50], [4, 0], [8, offset + central], [4, 1]);
  }
  yield record([4, 0x06054b50], [2, 0], [2, 0], [2, zip64 ? 0xffff : count], [2, zip64 ? 0xffff : count], [4, zip64 ? LIMIT : central], [4, zip64 ? LIMIT : offset], [2, 0]);
}
