// Client-safe media library types and helpers (no secrets, no server imports).

/** Sanity image asset document id: image-<sha1>-<w>x<h>-<ext>. */
export const ASSET_ID_RE = /^image-[a-f0-9]+-\d+x\d+-[a-z0-9]+$/i;

export type MediaFilter = 'all' | 'unused' | 'noalt' | 'month';
export type MediaSort = 'new' | 'old' | 'big';

export const MEDIA_FILTERS: readonly MediaFilter[] = ['all', 'unused', 'noalt', 'month'];
export const MEDIA_SORTS: readonly MediaSort[] = ['new', 'old', 'big'];
export const MEDIA_PAGE_SIZE = 48;
export const PICKER_PAGE_SIZE = 24;

export const MEDIA_FILTER_LABELS: Record<MediaFilter, string> = {
  all: 'Tümü',
  unused: 'Kullanılmayan',
  noalt: 'Alt metni eksik',
  month: 'Bu ay',
};

export const MEDIA_SORT_LABELS: Record<MediaSort, string> = {
  new: 'Yeni',
  old: 'Eski',
  big: 'Büyük',
};

export const META_LIMITS = { title: 200, altText: 300, description: 1000 } as const;

export interface MediaRow {
  id: string;
  url: string;
  filename: string;
  title?: string;
  altText?: string;
  description?: string;
  width: number;
  height: number;
  size: number;
  mimeType: string;
  createdAt: string;
  uses?: number;
}

export interface MediaUsage {
  id: string;
  type: string;
  label: string;
}

export interface MediaDetail {
  asset: MediaRow;
  usedBy: MediaUsage[];
  inTrash: number;
}

export interface MediaMeta {
  title: string | null;
  altText: string | null;
  description: string | null;
}

export interface MediaPage {
  rows: MediaRow[];
  total: number;
  page: number;
  pageCount: number;
}

export function isMediaFilter(v: unknown): v is MediaFilter {
  return typeof v === 'string' && (MEDIA_FILTERS as readonly string[]).includes(v);
}

export function isMediaSort(v: unknown): v is MediaSort {
  return typeof v === 'string' && (MEDIA_SORTS as readonly string[]).includes(v);
}

function clean(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim().slice(0, max).trim();
  return t === '' ? null : t;
}

/** Trim and cap the editable asset fields; empty becomes null (the field is unset). */
export function sanitizeMeta(raw: unknown): MediaMeta {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    title: clean(r.title, META_LIMITS.title),
    altText: clean(r.altText, META_LIMITS.altText),
    description: clean(r.description, META_LIMITS.description),
  };
}

/** Turkish byte formatting: 4,2 MB, 812 KB, 12 B. */
export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = n;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  if (i === 0) return `${Math.round(value)} B`;
  const text = value >= 100 ? String(Math.round(value)) : value.toFixed(1).replace(/\.0$/, '');
  return `${text.replace('.', ',')} ${units[i]}`;
}

export const IN_USE_MESSAGE = (n: number) => `Bu görsel ${n} yerde kullanılıyor; önce oradan kaldırın.`;
export const IN_TRASH_MESSAGE =
  'Bu görsel Çöp Kutusu’ndaki bir içerikte kayıtlı; önce çöpü boşaltın veya içeriği geri yükleyin.';

/** What "Görseli değiştir" would change (lib/admin/mediaReplace.ts). */
export interface ReplacePlan {
  /** Documents (drafts and published counted separately) that reference the old asset. */
  docs: number;
  /** Individual references across them. */
  refs: number;
  /** Distinct content items (a draft + its published copy count once). */
  items: number;
}
