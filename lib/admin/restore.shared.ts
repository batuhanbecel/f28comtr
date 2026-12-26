/**
 * Pure helpers shared by the trash restore and the revision restore
 * (server) and the revisions diff view (server page). Client-safe: no
 * Sanity client, no Node APIs.
 */

import type { Capability } from './permissions';

/**
 * The capability that edits documents of `type` — a revision restore writes
 * into that type's draft, so it needs the same right as the type's editor
 * (on top of `revisions.restore`).
 */
export function restoreCapability(type: string): Capability {
  if (type.endsWith('PageCopy')) return 'pages.edit';
  if (type === 'siteAssets') return 'assets.edit';
  if (type === 'seoOverride') return 'seo.edit';
  return 'content.edit';
}

/** Sanity system keys never compared or restored. */
export const SYSTEM_KEYS: ReadonlySet<string> = new Set(['_id', '_rev', '_createdAt', '_updatedAt', '_type']);

/** Keys a restore never reverts (orderRank is a live meta field, like Studio's orderable list). */
export const NEVER_RESTORED: ReadonlySet<string> = new Set(['orderRank']);

/** Same rule as saveDraftFields' FIELD_RE: plain top-level field names only. */
const FIELD_RE = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** The id this value points at when it is a reference or an image/file holder (`asset._ref`), else null. */
function pointedRef(v: unknown): string | null {
  if (!isPlainObject(v)) return null;
  if (typeof v._ref === 'string' && v._ref) return v._ref;
  const asset = v.asset;
  if (isPlainObject(asset) && typeof asset._ref === 'string' && asset._ref) return asset._ref;
  return null;
}

/**
 * Drop references whose target no longer exists, so Sanity accepts the
 * restored document. Array items whose `_ref` (or `asset._ref`) is missing
 * are removed; an object field holding such a reference is unset. Returns a
 * new value and the number of removals.
 */
export function stripMissingRefs<T>(value: T, missing: ReadonlySet<string>): { value: T; removed: number } {
  let removed = 0;
  const walk = (node: unknown, depth: number): unknown => {
    if (depth > 64 || node === null || typeof node !== 'object') return node;
    if (Array.isArray(node)) {
      const out: unknown[] = [];
      for (const item of node) {
        const ref = pointedRef(item);
        if (ref && missing.has(ref)) {
          removed++;
          continue;
        }
        out.push(walk(item, depth + 1));
      }
      return out;
    }
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(node as Record<string, unknown>)) {
      const ref = pointedRef(child);
      if (ref && missing.has(ref)) {
        removed++;
        continue;
      }
      out[key] = walk(child, depth + 1);
    }
    return out;
  };
  if (missing.size === 0) return { value, removed: 0 };
  return { value: walk(value, 0) as T, removed };
}

const isAbsent = (v: unknown) => v === undefined || v === null;

/** Structural equality for JSON values (key order ignored). */
export function jsonEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (isAbsent(a) && isAbsent(b)) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const bb = b as unknown[];
    return a.length === bb.length && a.every((x, i) => jsonEqual(x, bb[i]));
  }
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  const keys = new Set([...Object.keys(ao), ...Object.keys(bo)]);
  for (const k of keys) if (!jsonEqual(ao[k], bo[k])) return false;
  return true;
}

export interface FieldDiff {
  key: string;
  before: unknown;
  after: unknown;
  kind: 'added' | 'removed' | 'changed';
}

/**
 * Top-level differences from `a` (before) to `b` (after), ignoring system
 * keys and any extra `ignore` keys. null/undefined count as absent. Keys
 * keep the order of `b`, then the keys only in `a`.
 */
export function topLevelDiff(
  a: Record<string, unknown> | null | undefined,
  b: Record<string, unknown> | null | undefined,
  ignore: Iterable<string> = [],
): FieldDiff[] {
  const skip = new Set([...SYSTEM_KEYS, ...ignore]);
  const before = a ?? {};
  const after = b ?? {};
  const keys = [...new Set([...Object.keys(after), ...Object.keys(before)])].filter((k) => !skip.has(k));
  const out: FieldDiff[] = [];
  for (const key of keys) {
    const x = before[key];
    const y = after[key];
    if (jsonEqual(x, y)) continue;
    const kind = isAbsent(x) ? 'added' : isAbsent(y) ? 'removed' : 'changed';
    out.push({ key, before: isAbsent(x) ? null : x, after: isAbsent(y) ? null : y, kind });
  }
  return out;
}

/**
 * Fields to write into the draft so it matches `revision`: every top-level
 * key of the revision (except system keys, `_`-prefixed keys and orderRank)
 * plus `null` (= unset) for current keys the revision does not have.
 */
export function restorableFields(
  revision: Record<string, unknown>,
  current: Record<string, unknown> | null | undefined,
): Record<string, unknown | null> {
  const keep = (k: string) => FIELD_RE.test(k) && !SYSTEM_KEYS.has(k) && !NEVER_RESTORED.has(k);
  const out: Record<string, unknown | null> = {};
  for (const [key, value] of Object.entries(revision)) {
    if (keep(key)) out[key] = value === undefined ? null : value;
  }
  for (const key of Object.keys(current ?? {})) {
    if (keep(key) && !(key in out)) out[key] = null;
  }
  return out;
}

/** Field labels per document type (TR). `common` applies to every type; unknown keys show the key itself. */
export const FIELD_LABELS: Record<string, Record<string, string>> = {
  common: {
    brand: 'Marka',
    title: 'Başlık',
    name: 'Ad',
    fullName: 'Ad Soyad',
    slug: 'Adres',
    images: 'Görseller',
    image: 'Görsel',
    imageAlt: 'Görsel açıklaması',
    description: 'Açıklama',
    year: 'Yıl',
    agency: 'Ajans',
    tags: 'Etiketler',
    credits: 'Künye',
    category: 'Kategori',
    instagramUrl: 'Instagram',
    instagram: 'Instagram',
    email: 'E-posta',
    pageKey: 'Sayfa',
    tr: 'Türkçe',
    en: 'İngilizce',
    heroTitle: 'Hero başlığı',
    heroSubtitle: 'Hero alt başlığı',
    intro: 'Giriş',
    seoTitle: 'SEO başlığı',
    seoDescription: 'SEO açıklaması',
  },
  aiWork: { brandKey: 'Marka anahtarı' },
  photographer: {
    roles: 'Roller',
    title: 'Unvan (eski)',
    preview: 'Önizleme görseli',
    portfolioImages: 'Portfolyo görselleri',
  },
  productionProject: { photographers: 'Fotoğrafçılar', retouchers: 'Rötuşçular' },
  seoOverride: { pageKey: 'Sayfa', tr: 'Türkçe SEO', en: 'İngilizce SEO' },
  siteAssets: { landingImages: 'Açılış görselleri', logos: 'Logolar', transferImages: 'Transfer arka planı' },
  homeV2PageCopy: { aiSceneItems: 'AI sahnesi görselleri', selectedWorks: 'Öne çıkan işler' },
  productionPageCopy: { selectedWorks: 'Seçili işler' },
};

export function fieldLabel(type: string, key: string): string {
  return FIELD_LABELS[type]?.[key] ?? FIELD_LABELS.common[key] ?? key;
}

const TEXT_MAX = 200;

function truncate(s: string, max = TEXT_MAX): string {
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

function looksLikeImage(v: unknown): boolean {
  if (!isPlainObject(v)) return false;
  if (v._type === 'image') return true;
  const asset = v.asset;
  if (isPlainObject(asset) && typeof asset._ref === 'string' && asset._ref.startsWith('image-')) return true;
  return isPlainObject(v.image) && looksLikeImage(v.image);
}

/**
 * Short human summary of a field value for the diff: arrays as counts
 * ('12 görsel'), strings cut at 200 chars, slugs as their text, { tr, en }
 * pairs side by side, other objects as truncated JSON.
 */
export function summarizeValue(value: unknown): string {
  if (value === undefined || value === null || value === '') return '—';
  if (typeof value === 'string') return truncate(value);
  if (typeof value === 'number') return String(value);
  if (typeof value === 'boolean') return value ? 'Evet' : 'Hayır';
  if (Array.isArray(value)) {
    if (value.length === 0) return 'boş liste';
    if (value.every((v) => typeof v === 'string')) return truncate(value.join(', '));
    const noun = value.some(looksLikeImage) ? 'görsel' : value.every((v) => pointedRef(v)) ? 'referans' : 'öğe';
    return `${value.length} ${noun}`;
  }
  if (isPlainObject(value)) {
    if (typeof value.current === 'string') return truncate(value.current);
    if (looksLikeImage(value)) return 'Görsel';
    if (typeof value._ref === 'string') return `Referans (${truncate(value._ref, 60)})`;
    const keys = Object.keys(value).filter((k) => !k.startsWith('_'));
    if (keys.length > 0 && keys.every((k) => k === 'tr' || k === 'en') && keys.every((k) => typeof value[k] === 'string' || value[k] == null)) {
      return truncate(keys.map((k) => `${k.toUpperCase()}: ${value[k] ?? '—'}`).join(' · '));
    }
    try {
      return truncate(JSON.stringify(value));
    } catch {
      return 'Nesne';
    }
  }
  return '—';
}
