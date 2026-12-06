/**
 * Field-level document diff for the revisions compare view (/admin/revisions/[id]).
 * Pure and client-safe: no Sanity client, no Node APIs.
 *
 * `diffDocuments(before, after)` walks both documents and returns one entry
 * per changed leaf field: strings get a word diff, single images and
 * references are compared by what they point at, arrays are summarized
 * (counts, items added/removed, reordered) and plain objects are walked into
 * (`credits.photographers`, `description.tr`), so a localized field shows
 * which language changed.
 */

import { jsonEqual, summarizeValue, SYSTEM_KEYS } from './restore.shared';

/* ── Word diff ─────────────────────────────────────────────────────────── */

export type WordOp = 'same' | 'add' | 'del';

export interface WordSegment {
  op: WordOp;
  text: string;
}

/** Above this many LCS cells the changed middle is shown as one removal + one addition. */
export const WORD_DIFF_MAX_CELLS = 250_000;

/** Words and the whitespace between them, in order (joining the tokens gives the text back). */
export function tokenizeWords(text: string): string[] {
  return text.match(/\s+|[^\s]+/g) ?? [];
}

function pushSegment(out: WordSegment[], op: WordOp, text: string): void {
  if (!text) return;
  const last = out[out.length - 1];
  if (last && last.op === op) last.text += text;
  else out.push({ op, text });
}

/** LCS table walk over `a` and `b` (both short enough, checked by the caller). */
function lcsSegments(a: string[], b: string[], out: WordSegment[]): void {
  const n = a.length;
  const m = b.length;
  const width = m + 1;
  // lengths[i][j] = LCS length of a[i..] and b[j..]
  const lengths = new Uint32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lengths[i * width + j] =
        a[i] === b[j]
          ? lengths[(i + 1) * width + j + 1] + 1
          : Math.max(lengths[(i + 1) * width + j], lengths[i * width + j + 1]);
    }
  }
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      pushSegment(out, 'same', a[i]);
      i++;
      j++;
    } else if (lengths[(i + 1) * width + j] >= lengths[i * width + j + 1]) {
      pushSegment(out, 'del', a[i++]);
    } else {
      pushSegment(out, 'add', b[j++]);
    }
  }
  while (i < n) pushSegment(out, 'del', a[i++]);
  while (j < m) pushSegment(out, 'add', b[j++]);
}

/**
 * Whitespace-only "same" runs between two changes are folded into the
 * changes, so "a b c" → "x y z" reads as one removal and one addition
 * instead of word-by-word confetti.
 */
function foldWhitespace(segments: WordSegment[]): WordSegment[] {
  const out: WordSegment[] = [];
  for (let k = 0; k < segments.length; k++) {
    const seg = segments[k];
    const prev = segments[k - 1];
    const next = segments[k + 1];
    if (seg.op === 'same' && /^\s+$/.test(seg.text) && prev && next && prev.op !== 'same' && next.op !== 'same') {
      pushSegment(out, 'del', seg.text);
      pushSegment(out, 'add', seg.text);
      continue;
    }
    pushSegment(out, seg.op, seg.text);
  }
  // Group: within a run of changes, removals first, then additions.
  const grouped: WordSegment[] = [];
  let k = 0;
  while (k < out.length) {
    if (out[k].op === 'same') {
      grouped.push(out[k++]);
      continue;
    }
    let del = '';
    let add = '';
    while (k < out.length && out[k].op !== 'same') {
      if (out[k].op === 'del') del += out[k].text;
      else add += out[k].text;
      k++;
    }
    pushSegment(grouped, 'del', del);
    pushSegment(grouped, 'add', add);
  }
  return grouped;
}

/**
 * Word-level diff from `before` to `after`. Common leading and trailing
 * words are matched first; the middle runs through an LCS (or, when it is
 * huge, becomes one removal and one addition).
 */
export function diffWords(before: string, after: string): WordSegment[] {
  if (before === after) return before ? [{ op: 'same', text: before }] : [];
  const a = tokenizeWords(before);
  const b = tokenizeWords(after);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const out: WordSegment[] = [];
  pushSegment(out, 'same', a.slice(0, start).join(''));
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  if (midA.length * midB.length > WORD_DIFF_MAX_CELLS) {
    pushSegment(out, 'del', midA.join(''));
    pushSegment(out, 'add', midB.join(''));
  } else {
    lcsSegments(midA, midB, out);
  }
  pushSegment(out, 'same', a.slice(endA).join(''));
  return foldWhitespace(out);
}

/** The segments one column shows: `before` = same + removed, `after` = same + added. */
export function sideSegments(segments: readonly WordSegment[], side: 'before' | 'after'): WordSegment[] {
  const drop: WordOp = side === 'before' ? 'add' : 'del';
  return segments.filter((s) => s.op !== drop);
}

/** Number of words added and removed. */
export function wordStats(segments: readonly WordSegment[]): { added: number; removed: number } {
  const count = (s: string) => (s.match(/[^\s]+/g) ?? []).length;
  let added = 0;
  let removed = 0;
  for (const s of segments) {
    if (s.op === 'add') added += count(s.text);
    else if (s.op === 'del') removed += count(s.text);
  }
  return { added, removed };
}

/* ── Value shapes ──────────────────────────────────────────────────────── */

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

const isAbsent = (v: unknown) => v === undefined || v === null || v === '';

/** Absent, or an empty list: Sanity leaves `[]` behind when the last item is removed, so `[]` ≡ unset. */
const isEmpty = (v: unknown) => isAbsent(v) || (Array.isArray(v) && v.length === 0);

/** Asset id of an image value (`{ asset: { _ref } }`), else null. */
export function imageAssetRef(v: unknown): string | null {
  if (!isPlainObject(v)) return null;
  const asset = v.asset;
  if (isPlainObject(asset) && typeof asset._ref === 'string' && asset._ref.startsWith('image-')) return asset._ref;
  return null;
}

function isImageLike(v: unknown): boolean {
  return isPlainObject(v) && (v._type === 'image' || imageAssetRef(v) !== null);
}

/** Target id of a reference (`{ _ref }`), else null. Images are not references here. */
export function referenceId(v: unknown): string | null {
  if (!isPlainObject(v) || isImageLike(v)) return null;
  return typeof v._ref === 'string' && v._ref ? v._ref : null;
}

function isSlugLike(v: unknown): v is { current?: string } {
  return isPlainObject(v) && (v._type === 'slug' || (typeof v.current === 'string' && Object.keys(v).every((k) => k === 'current' || k.startsWith('_'))));
}

/* ── Array items ───────────────────────────────────────────────────────── */

export type ArrayItemKind = 'image' | 'reference' | 'text' | 'object';

export interface ArrayItemSummary {
  /** Identity used to match items across versions. */
  id: string;
  kind: ArrayItemKind;
  /** Image asset id or reference target. */
  ref?: string;
  /** Text items, image alt text, or a short summary of an object. */
  text?: string;
}

/** Items listed per side at most; the rest is counted in `addedMore` / `removedMore`. */
export const ARRAY_ITEMS_MAX = 50;

function itemSummary(item: unknown): Omit<ArrayItemSummary, 'id'> {
  const asset = imageAssetRef(item);
  if (asset || isImageLike(item)) {
    const alt = isPlainObject(item) && typeof item.alt === 'string' && item.alt.trim() ? item.alt.trim() : undefined;
    return { kind: 'image', ...(asset ? { ref: asset } : {}), ...(alt ? { text: alt } : {}) };
  }
  const ref = referenceId(item);
  if (ref) return { kind: 'reference', ref };
  if (typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean') return { kind: 'text', text: String(item) };
  return { kind: 'object', text: summarizeValue(item) };
}

function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`;
  if (isPlainObject(v)) {
    return `{${Object.keys(v)
      .filter((k) => k !== '_key')
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableJson(v[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

/**
 * Identity of an array item: `_key` when present, else what it points at
 * (asset or reference), else its value. Duplicates get a `#n` suffix so
 * counts stay right.
 */
function itemIds(items: readonly unknown[]): string[] {
  const seen = new Map<string, number>();
  return items.map((item) => {
    let id: string;
    if (isPlainObject(item) && typeof item._key === 'string' && item._key) id = `k:${item._key}`;
    else if (imageAssetRef(item)) id = `a:${imageAssetRef(item)}`;
    else if (referenceId(item)) id = `r:${referenceId(item)}`;
    else id = `v:${stableJson(item)}`;
    const n = seen.get(id) ?? 0;
    seen.set(id, n + 1);
    return n === 0 ? id : `${id}#${n}`;
  });
}

export interface ArrayChange {
  type: 'array';
  /** What the items are, for "12 görsel". */
  noun: 'görsel' | 'referans' | 'etiket' | 'öğe';
  beforeCount: number;
  afterCount: number;
  added: ArrayItemSummary[];
  removed: ArrayItemSummary[];
  addedMore: number;
  removedMore: number;
  /** Items present on both sides whose content changed (e.g. alt text, crop). */
  changedCount: number;
  /** The items both sides share are in a different order. */
  reordered: boolean;
}

function arrayNoun(items: readonly unknown[]): ArrayChange['noun'] {
  if (items.length === 0) return 'öğe';
  if (items.some(isImageLike)) return 'görsel';
  if (items.every((i) => referenceId(i))) return 'referans';
  if (items.every((i) => typeof i === 'string')) return 'etiket';
  return 'öğe';
}

export function diffArrays(before: readonly unknown[], after: readonly unknown[]): ArrayChange {
  const beforeIds = itemIds(before);
  const afterIds = itemIds(after);
  const beforeSet = new Set(beforeIds);
  const afterSet = new Set(afterIds);
  const beforeById = new Map(beforeIds.map((id, i) => [id, before[i]]));

  const added: ArrayItemSummary[] = [];
  const removed: ArrayItemSummary[] = [];
  let addedTotal = 0;
  let removedTotal = 0;
  let changedCount = 0;
  const sharedAfter: string[] = [];

  afterIds.forEach((id, i) => {
    if (!beforeSet.has(id)) {
      addedTotal++;
      if (added.length < ARRAY_ITEMS_MAX) added.push({ id, ...itemSummary(after[i]) });
      return;
    }
    sharedAfter.push(id);
    if (!jsonEqual(beforeById.get(id), after[i])) changedCount++;
  });
  const sharedBefore: string[] = [];
  beforeIds.forEach((id, i) => {
    if (!afterSet.has(id)) {
      removedTotal++;
      if (removed.length < ARRAY_ITEMS_MAX) removed.push({ id, ...itemSummary(before[i]) });
      return;
    }
    sharedBefore.push(id);
  });

  return {
    type: 'array',
    noun: arrayNoun([...after, ...before]),
    beforeCount: before.length,
    afterCount: after.length,
    added,
    removed,
    addedMore: addedTotal - added.length,
    removedMore: removedTotal - removed.length,
    changedCount,
    reordered: sharedBefore.some((id, i) => sharedAfter[i] !== id),
  };
}

/* ── Field changes ─────────────────────────────────────────────────────── */

export type ChangeStatus = 'added' | 'removed' | 'changed';

export interface TextChange {
  type: 'text';
  segments: WordSegment[];
  added: number;
  removed: number;
}

export interface ImageSide {
  ref: string | null;
  alt?: string;
}

export interface ImageChange {
  type: 'image';
  before: ImageSide | null;
  after: ImageSide | null;
  /** Same asset on both sides: which image settings changed. */
  details: ('crop' | 'hotspot' | 'alt')[];
}

export interface ReferenceChange {
  type: 'reference';
  before: string | null;
  after: string | null;
}

export interface ValueChange {
  type: 'value';
  before: string;
  after: string;
}

export type FieldChange = TextChange | ImageChange | ReferenceChange | ArrayChange | ValueChange;

export interface FieldDiffEntry {
  /** Field path from the document root: ['description', 'tr']. */
  path: string[];
  status: ChangeStatus;
  change: FieldChange;
}

export interface DiffOptions {
  /** Top-level keys to skip (system keys are always skipped). */
  ignore?: Iterable<string>;
  /** How deep plain objects are walked before they are summarized as one value. Default 4. */
  maxDepth?: number;
  /** Stop after this many entries. Default 300. */
  maxEntries?: number;
}

function imageSide(v: unknown): ImageSide | null {
  if (isAbsent(v)) return null;
  const alt = isPlainObject(v) && typeof v.alt === 'string' && v.alt.trim() ? v.alt.trim() : undefined;
  return { ref: imageAssetRef(v), ...(alt ? { alt } : {}) };
}

function imageDetails(a: unknown, b: unknown): ImageChange['details'] {
  const x = isPlainObject(a) ? a : {};
  const y = isPlainObject(b) ? b : {};
  const out: ImageChange['details'] = [];
  if (!jsonEqual(x.crop, y.crop)) out.push('crop');
  if (!jsonEqual(x.hotspot, y.hotspot)) out.push('hotspot');
  if (!jsonEqual(x.alt, y.alt)) out.push('alt');
  return out;
}

function statusOf(a: unknown, b: unknown): ChangeStatus {
  if (isEmpty(a)) return 'added';
  if (isEmpty(b)) return 'removed';
  return 'changed';
}

function sortedKeys(a: Record<string, unknown>, b: Record<string, unknown>): string[] {
  return [...new Set([...Object.keys(b), ...Object.keys(a)])];
}

/**
 * Differences from `before` to `after`, one entry per changed leaf. Keys
 * keep the order of `after`, then the keys only in `before`. null,
 * undefined and '' all count as absent.
 */
export function diffDocuments(
  before: Record<string, unknown> | null | undefined,
  after: Record<string, unknown> | null | undefined,
  options: DiffOptions = {},
): FieldDiffEntry[] {
  const skip = new Set([...SYSTEM_KEYS, ...(options.ignore ?? [])]);
  const maxDepth = options.maxDepth ?? 4;
  const maxEntries = options.maxEntries ?? 300;
  const out: FieldDiffEntry[] = [];

  const walk = (path: string[], a: unknown, b: unknown): void => {
    if (out.length >= maxEntries) return;
    if (jsonEqual(a, b) || (isEmpty(a) && isEmpty(b))) return;
    const status = statusOf(a, b);
    const push = (change: FieldChange) => out.push({ path, status, change });

    // Strings (and slugs) → word diff
    const textOf = (v: unknown): string | null =>
      typeof v === 'string' ? v : isSlugLike(v) && typeof v.current === 'string' ? v.current : null;
    const ta = isAbsent(a) ? '' : textOf(a);
    const tb = isAbsent(b) ? '' : textOf(b);
    if (ta !== null && tb !== null) {
      if (ta === tb) return; // slug wrapper changed only (e.g. _type)
      const segments = diffWords(ta, tb);
      push({ type: 'text', segments, ...wordStats(segments) });
      return;
    }

    if (isImageLike(a) || isImageLike(b)) {
      if ((isAbsent(a) || isImageLike(a)) && (isAbsent(b) || isImageLike(b))) {
        const before = imageSide(a);
        const after = imageSide(b);
        const details = before && after && before.ref === after.ref ? imageDetails(a, b) : [];
        push({ type: 'image', before, after, details });
        return;
      }
    }

    const ra = referenceId(a);
    const rb = referenceId(b);
    if ((ra || isAbsent(a)) && (rb || isAbsent(b)) && (ra || rb)) {
      if (ra === rb) return; // only _weak / _key changed
      push({ type: 'reference', before: ra, after: rb });
      return;
    }

    if ((Array.isArray(a) || isAbsent(a)) && (Array.isArray(b) || isAbsent(b))) {
      push(diffArrays(Array.isArray(a) ? a : [], Array.isArray(b) ? b : []));
      return;
    }

    const objA = isPlainObject(a) || isAbsent(a);
    const objB = isPlainObject(b) || isAbsent(b);
    if (objA && objB && path.length < maxDepth) {
      const x = isPlainObject(a) ? a : {};
      const y = isPlainObject(b) ? b : {};
      // Every child that really differs adds its own entry; children that differ only in
      // ignorable ways ('' vs unset, `[]`, a reference's `_weak`, a slug's `_type`) add none.
      for (const key of sortedKeys(x, y)) {
        if (key.startsWith('_')) continue;
        walk([...path, key], x[key], y[key]);
      }
      return;
    }

    push({ type: 'value', before: summarizeValue(a), after: summarizeValue(b) });
  };

  const x = before ?? {};
  const y = after ?? {};
  for (const key of sortedKeys(x, y)) {
    if (skip.has(key)) continue;
    walk([key], x[key], y[key]);
  }
  return out;
}

/** Top-level keys present on either side that `entries` does not touch (for "show unchanged fields"). */
export function unchangedKeys(
  before: Record<string, unknown> | null | undefined,
  after: Record<string, unknown> | null | undefined,
  entries: readonly FieldDiffEntry[],
  ignore: Iterable<string> = [],
): string[] {
  const skip = new Set([...SYSTEM_KEYS, ...ignore]);
  const touched = new Set(entries.map((e) => e.path[0]));
  return sortedKeys(before ?? {}, after ?? {}).filter((k) => !skip.has(k) && !touched.has(k) && !k.startsWith('_'));
}

/** Reference targets and image assets mentioned anywhere in `entries` (to resolve labels and thumbnails). */
export function diffRefs(entries: readonly FieldDiffEntry[]): { refIds: string[]; assetRefs: string[] } {
  const refIds = new Set<string>();
  const assetRefs = new Set<string>();
  for (const { change } of entries) {
    if (change.type === 'reference') {
      if (change.before) refIds.add(change.before);
      if (change.after) refIds.add(change.after);
    } else if (change.type === 'image') {
      if (change.before?.ref) assetRefs.add(change.before.ref);
      if (change.after?.ref) assetRefs.add(change.after.ref);
    } else if (change.type === 'array') {
      for (const item of [...change.added, ...change.removed]) {
        if (item.kind === 'reference' && item.ref) refIds.add(item.ref);
        if (item.kind === 'image' && item.ref) assetRefs.add(item.ref);
      }
    }
  }
  return { refIds: [...refIds], assetRefs: [...assetRefs] };
}
