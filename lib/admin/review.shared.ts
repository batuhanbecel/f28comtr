/**
 * Review workflow — pure, client-safe helpers. An author who cannot publish
 * sends the draft for review; the request lives in the private document
 * `admin.review.<publishedId>` until someone publishes, discards or closes it.
 */

export const REVIEW_TYPE = 'adminReview';
export const REVIEW_NOTE_MAX = 500;

/** Content types that can be sent for review (the ones an author can edit). */
export const REVIEW_DOC_TYPES = ['aiWork', 'photographer', 'productionProject', 'seoOverride'] as const;
export type ReviewDocType = (typeof REVIEW_DOC_TYPES)[number];

export const isReviewDocType = (v: unknown): v is ReviewDocType =>
  typeof v === 'string' && (REVIEW_DOC_TYPES as readonly string[]).includes(v);

export interface ReviewRequest {
  docId: string;
  docType: string;
  /** Requesting user id. */
  by: string;
  name: string;
  note?: string;
  /** ISO time of the request. */
  at: string;
  /** Document label at request time. */
  label?: string;
}

/** Liveness fields read next to a request (see REVIEW_LIVE_FIELDS in review.ts). */
export interface ReviewLiveness {
  /** `_createdAt` of the draft the request was made on (stored with the request). */
  draftCreatedAt?: unknown;
  /** `_createdAt` of the draft that exists now, or null when there is none. */
  currentDraftCreatedAt?: unknown;
}

/**
 * A request belongs to the draft it was made on. It lapses when that draft is
 * gone (published or discarded anywhere, Studio included) or was replaced by
 * a newer draft. Requests stored before `draftCreatedAt` existed only need a draft.
 */
export function reviewIsLive(row: ReviewLiveness | null | undefined): boolean {
  if (!row || typeof row.currentDraftCreatedAt !== 'string' || !row.currentDraftCreatedAt) return false;
  return typeof row.draftCreatedAt !== 'string' || row.draftCreatedAt === row.currentDraftCreatedAt;
}

/** Private review document id. `publishedId` must already be validated (assertDocId). */
export function reviewDocId(publishedId: string): string {
  return `admin.review.${publishedId}`;
}

/** Trimmed note (control characters dropped, ≤ REVIEW_NOTE_MAX) or undefined. */
export function sanitizeReviewNote(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const s = raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
  if (!s) return undefined;
  return s.length > REVIEW_NOTE_MAX ? s.slice(0, REVIEW_NOTE_MAX) : s;
}

/** Normalizes a stored request (null when required fields are missing). */
export function toReviewRequest(row: Partial<ReviewRequest> | null | undefined): ReviewRequest | null {
  if (!row || typeof row.docId !== 'string' || typeof row.at !== 'string' || typeof row.by !== 'string') return null;
  return {
    docId: row.docId,
    docType: typeof row.docType === 'string' ? row.docType : '',
    by: row.by,
    name: typeof row.name === 'string' && row.name.trim() ? row.name.trim() : 'Bir yazar',
    note: sanitizeReviewNote(row.note),
    at: row.at,
    label: typeof row.label === 'string' && row.label.trim() ? row.label.trim() : undefined,
  };
}
