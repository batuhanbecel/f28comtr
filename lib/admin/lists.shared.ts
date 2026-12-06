/** Pure, client-safe helpers for the WordPress-style content lists (no server imports). */

import type { DocStatus, ListStatus } from './types';

export type ListType = 'aiWork' | 'photographer' | 'productionProject' | 'seoOverride';

export const LIST_TYPES: readonly ListType[] = ['aiWork', 'photographer', 'productionProject', 'seoOverride'];

export const isListType = (v: unknown): v is ListType => typeof v === 'string' && (LIST_TYPES as readonly string[]).includes(v);

export const LIST_PAGE_SIZE = 50;

export interface ListRow {
  id: string;
  type: ListType;
  label: string;
  sub?: string;
  slug?: string;
  thumb?: string;
  status: DocStatus;
  scheduled?: { runAt: string; action: 'publish' | 'unpublish' };
  updatedAt?: string;
  orderRank?: string;
  /** AI works: 'fullAi' | 'hybrid'. */
  category?: string;
  /** Artists: role keys. */
  roles?: string[];
  imageCount?: number;
  /** Open review request ("İncelemeye gönder", lib/admin/review.ts). */
  review?: { name: string; at: string; note?: string };
}

/** List tab values: the shared statuses plus 'review' ("İnceleme bekleyen", editors+). */
export type ListFilterStatus = ListStatus | 'review';

/** Tab label for the review filter. */
export const REVIEW_TAB_LABEL = 'İnceleme bekleyen';

const fold = (s: string) => s.toLocaleLowerCase('tr');

/**
 * published = status published|changed; draft = status draft; scheduled = has a
 * pending schedule; review = has an open review request. 'trash' lives on its
 * own page, so it never matches here.
 */
export function filterRows(rows: ListRow[], opts: { status: ListFilterStatus; q: string }): ListRow[] {
  const q = fold((opts.q ?? '').trim());
  return rows.filter((row) => {
    switch (opts.status) {
      case 'published':
        if (row.status !== 'published' && row.status !== 'changed') return false;
        break;
      case 'draft':
        if (row.status !== 'draft') return false;
        break;
      case 'scheduled':
        if (!row.scheduled) return false;
        break;
      case 'review':
        if (!row.review) return false;
        break;
      case 'trash':
        return false;
      default:
        break;
    }
    if (!q) return true;
    return fold([row.label, row.sub ?? '', row.slug ?? ''].join(' ')).includes(q);
  });
}

export function countByStatus(rows: ListRow[]): {
  all: number;
  published: number;
  draft: number;
  scheduled: number;
} {
  let published = 0;
  let draft = 0;
  let scheduled = 0;
  for (const row of rows) {
    if (row.status === 'published' || row.status === 'changed') published++;
    else if (row.status === 'draft') draft++;
    if (row.scheduled) scheduled++;
  }
  return { all: rows.length, published, draft, scheduled };
}

/** Rows with an open review request (the "İnceleme bekleyen" tab count). */
export function countReview(rows: ListRow[]): number {
  let n = 0;
  for (const row of rows) if (row.review) n++;
  return n;
}

export function paginate<T>(
  rows: T[],
  page: number,
  size: number = LIST_PAGE_SIZE,
): { rows: T[]; page: number; pageCount: number } {
  const pageSize = Math.max(1, Math.floor(size) || LIST_PAGE_SIZE);
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const n = Number.isFinite(page) ? Math.floor(page) : 1;
  const current = Math.min(Math.max(1, n), pageCount);
  return {
    rows: rows.slice((current - 1) * pageSize, current * pageSize),
    page: current,
    pageCount,
  };
}

const SCHEDULE_FORMAT = new Intl.DateTimeFormat('tr-TR', {
  timeZone: 'Europe/Istanbul',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** 'Planlı · 24 Ara 09:00' (unpublish schedules read 'Planlı kaldırma · …'). */
export function scheduleLabel(s: { runAt: string; action: 'publish' | 'unpublish' }): string {
  const t = Date.parse(s.runAt);
  const when = Number.isFinite(t) ? SCHEDULE_FORMAT.format(t) : '';
  const head = s.action === 'unpublish' ? 'Planlı kaldırma' : 'Planlı';
  return when ? `${head} · ${when}` : head;
}
