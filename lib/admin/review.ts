import 'server-only';

import { logActivity } from './activity';
import { adminClient } from './client';
import { assertDocId, docLabel, toDraftId, type SanityDocBase } from './docs';
import {
  isReviewDocType,
  REVIEW_TYPE,
  reviewDocId,
  reviewIsLive,
  type ReviewLiveness,
  sanitizeReviewNote,
  toReviewRequest,
  type ReviewRequest,
} from './review.shared';
import { adminHrefFor, TYPE_LABELS } from './routes';
import type { ActivityAction } from './types';

/**
 * Review requests: `admin.review.<publishedId>` {docId, docType, by, name,
 * note, at, label, draftCreatedAt}. Created by an author's "İncelemeye gönder",
 * removed by publishDocument / discardDraft (lib/admin/docs.ts), trash or
 * "İncelemeyi kapat". A publish/discard outside the panel (Studio) cannot
 * remove it, so every read checks it still belongs to the current draft
 * (reviewIsLive) and the daily cron purges the lapsed ones.
 */

type Actor = { id: string; name: string };

const REVIEW_REQUEST_ACTION: ActivityAction = 'review_request';

export const NOTHING_TO_REVIEW_MESSAGE = 'İncelenecek taslak yok — önce bir değişiklik yapın.';

const FIELDS = `docId, docType, by, name, note, at, label`;
/** Draft the request was made on vs the draft that exists now (reviewIsLive). */
const REVIEW_LIVE_FIELDS = `draftCreatedAt, "currentDraftCreatedAt": *[_id == "drafts." + ^.docId][0]._createdAt`;

type ReviewRow = Partial<ReviewRequest> & ReviewLiveness & { _id?: string };

/** The open request for a document, or null (also when it no longer matches the current draft). */
export async function getReview(docId: string): Promise<ReviewRequest | null> {
  const pid = assertDocId(docId);
  const row = await adminClient().fetch<ReviewRow | null>(`*[_id == $id][0]{${FIELDS}, ${REVIEW_LIVE_FIELDS}}`, {
    id: reviewDocId(pid),
  });
  return reviewIsLive(row) ? toReviewRequest(row) : null;
}

/**
 * Sends the current draft for review (replaces an earlier request for the
 * same document). Requires a draft: there must be something to publish.
 */
export async function requestReview(docId: string, type: string, actor: Actor, rawNote?: unknown): Promise<ReviewRequest> {
  const pid = assertDocId(docId);
  if (!isReviewDocType(type)) throw new Error('Bu içerik incelemeye gönderilemez.');
  const client = adminClient();
  const { draft, published } = await client.fetch<{ draft: SanityDocBase | null; published: { _type: string } | null }>(
    `{"draft": *[_id == $draftId][0], "published": *[_id == $id][0]{_type}}`,
    { id: pid, draftId: toDraftId(pid) },
  );
  if (!draft) throw new Error(NOTHING_TO_REVIEW_MESSAGE);
  if (draft._type !== type || (published && published._type !== type)) throw new Error('Belge türü uyuşmuyor');

  const note = sanitizeReviewNote(rawNote);
  const request: ReviewRequest = {
    docId: pid,
    docType: type,
    by: actor.id.slice(0, 128),
    name: (actor.name || 'Yazar').slice(0, 120),
    at: new Date().toISOString(),
    label: docLabel(draft, type),
    ...(note ? { note } : {}),
  };
  await client
    .transaction()
    .createOrReplace({
      _id: reviewDocId(pid),
      _type: REVIEW_TYPE,
      ...request,
      ...(typeof draft._createdAt === 'string' ? { draftCreatedAt: draft._createdAt } : {}),
    })
    .commit({ visibility: 'sync' });
  logActivity(actor, {
    action: REVIEW_REQUEST_ACTION,
    targetId: pid,
    targetType: type,
    label: request.label,
    detail: note,
  });
  return request;
}

/** Removes the request (publish, discard, "İncelemeyi kapat"). Returns whether one existed. */
export async function clearReview(docId: string): Promise<boolean> {
  const pid = assertDocId(docId);
  const id = reviewDocId(pid);
  const client = adminClient();
  const exists = await client.fetch<number>(`count(*[_id == $id])`, { id });
  if (!exists) return false;
  await client.transaction().delete(id).commit({ visibility: 'sync' });
  return true;
}

export interface PendingReview extends ReviewRequest {
  typeLabel: string;
  href: string;
}

/**
 * Open requests, newest first. A request only counts while the draft it was
 * made on exists: a draft that is gone or replaced (published or discarded
 * outside the panel, or the document trashed) leaves nothing to review.
 */
export async function listPendingReviews(limit = 20): Promise<PendingReview[]> {
  const n = Math.min(Math.max(1, Math.floor(limit)), 200);
  const rows = await adminClient().fetch<ReviewRow[]>(
    `*[_type == $type && _id in path("admin.review.**")] | order(at desc)[0...${n}]{${FIELDS}, ${REVIEW_LIVE_FIELDS}}`,
    { type: REVIEW_TYPE },
  );
  const out: PendingReview[] = [];
  for (const row of rows ?? []) {
    if (!reviewIsLive(row)) continue;
    const r = toReviewRequest(row);
    if (!r || !r.docType) continue;
    out.push({ ...r, typeLabel: TYPE_LABELS[r.docType] ?? r.docType, href: adminHrefFor(r.docType, r.docId) });
  }
  return out;
}

/** Open requests by document id (the lists' "İnceleme bekleyen" filter). */
export async function getPendingReviewMap(ids: string[]): Promise<Map<string, ReviewRequest>> {
  const list = ids.filter((x) => typeof x === 'string' && x).slice(0, 2000);
  const map = new Map<string, ReviewRequest>();
  if (list.length === 0) return map;
  const rows = await adminClient().fetch<ReviewRow[]>(
    `*[_type == $type && _id in path("admin.review.**") && docId in $ids]{${FIELDS}, ${REVIEW_LIVE_FIELDS}}`,
    { type: REVIEW_TYPE, ids: list },
  );
  for (const row of rows ?? []) {
    const r = reviewIsLive(row) ? toReviewRequest(row) : null;
    if (r) map.set(r.docId, r);
  }
  return map;
}

/** Cron housekeeping: deletes requests whose draft is gone or was replaced. Returns how many. */
export async function purgeStaleReviews(): Promise<number> {
  const client = adminClient();
  const rows = await client.fetch<ReviewRow[]>(
    `*[_type == $type && _id in path("admin.review.**")][0...500]{_id, ${REVIEW_LIVE_FIELDS}}`,
    { type: REVIEW_TYPE },
  );
  const stale = (rows ?? []).filter((r) => typeof r._id === 'string' && !reviewIsLive(r)).map((r) => r._id as string);
  if (stale.length === 0) return 0;
  const tx = client.transaction();
  for (const id of stale) tx.delete(id);
  await tx.commit({ visibility: 'async' });
  return stale.length;
}
