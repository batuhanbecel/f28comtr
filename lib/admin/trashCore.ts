import 'server-only';

import { randomUUID } from 'node:crypto';

import { logActivity } from './activity';
import { adminClient } from './client';
import {
  assertDocId,
  describeReferrers,
  docLabel,
  findReferrers,
  revalidateDocument,
  toDraftId,
  type DocActor,
  type SanityDocBase,
} from './docs';
import { collectRefs } from './refs';
import { reviewDocId } from './review.shared';

/**
 * Trash: "delete" in the panel moves the published document and its draft
 * into one private `admin.trash.<uuid>` document (type adminTrash, JSON
 * copies) for TRASH_DAYS days. F3 restores or deletes them; the cron purges
 * expired ones.
 */

export { collectRefs };

export const TRASH_DAYS = 30;
const DAY_MS = 86_400_000;
const HOME_COPY_IDS = ['homeV2PageCopy', 'drafts.homeV2PageCopy'];

export interface TrashDoc {
  _id: string;
  _type: 'adminTrash';
  originalId: string;
  originalType: string;
  label: string;
  slug?: string;
  published: string | null;
  draft: string | null;
  refIds: string[];
  assetRefs: string[];
  deletedAt: string;
  deletedBy: { id: string; name: string };
  purgeAfter: string;
  detached?: { docId: string; field: string }[];
}

function serialize(doc: SanityDocBase | null): string | null {
  if (!doc) return null;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { _rev, _updatedAt, ...rest } = doc;
  return JSON.stringify(rest);
}

/** Pure: the adminTrash document for a published/draft pair. */
export function buildTrashDoc(input: {
  trashId: string;
  id: string;
  type: string;
  published: SanityDocBase | null;
  draft: SanityDocBase | null;
  actor: DocActor;
  now: Date;
  detached?: { docId: string; field: string }[];
}): TrashDoc {
  const { published, draft } = input;
  const shown = draft ?? published;
  const refs = collectRefs([published, draft]);
  const slugValue = ((draft?.slug ?? published?.slug) as { current?: unknown } | undefined)?.current;
  const doc: TrashDoc = {
    _id: input.trashId,
    _type: 'adminTrash',
    originalId: input.id,
    originalType: input.type,
    label: docLabel(shown, input.type),
    published: serialize(published),
    draft: serialize(draft),
    refIds: refs.refIds.filter((r) => r !== input.id && r !== toDraftId(input.id)),
    assetRefs: refs.assetRefs,
    deletedAt: input.now.toISOString(),
    deletedBy: { id: input.actor.id, name: input.actor.name },
    purgeAfter: new Date(input.now.getTime() + TRASH_DAYS * DAY_MS).toISOString(),
  };
  if (typeof slugValue === 'string' && slugValue) doc.slug = slugValue;
  if (input.detached?.length) doc.detached = input.detached;
  return doc;
}

/**
 * Move a document (published + draft) to the trash in one transaction.
 * Refuses while other documents reference it, except an aiPortfolioItem with
 * `detachFromScene`: it is first removed from the home AI scene (published
 * and draft home copy) in the same transaction.
 */
export async function trashDocument(
  id: string,
  type: string,
  actor: DocActor,
  opts: { detachFromScene?: boolean } = {},
): Promise<{ trashId: string }> {
  const pid = assertDocId(id);
  const client = adminClient();
  const { published, draft } = await client.fetch<{ published: SanityDocBase | null; draft: SanityDocBase | null }>(
    `{"published": *[_id == $id][0], "draft": *[_id == $draftId][0]}`,
    { id: pid, draftId: toDraftId(pid) },
  );
  if (!published && !draft) throw new Error('Belge bulunamadı');
  if ((published && published._type !== type) || (draft && draft._type !== type)) throw new Error('Belge türü uyuşmuyor');

  const referrers = await findReferrers(pid);
  const canDetach = type === 'aiPortfolioItem' && opts.detachFromScene === true;
  const detach = canDetach ? referrers.filter((r) => HOME_COPY_IDS.includes(r.id)) : [];
  const blocking = referrers.filter((r) => !detach.includes(r));
  if (blocking.length > 0) {
    throw new Error(`Bu içerik başka yerlerde kullanılıyor: ${describeReferrers(blocking)}. Önce oradan kaldırın.`);
  }

  const now = new Date();
  const trashId = `admin.trash.${randomUUID()}`;
  const detached = detach.map((r) => ({ docId: r.id, field: 'aiSceneItems' }));
  const trash = buildTrashDoc({ trashId, id: pid, type, published, draft, actor, now, detached });

  const tx = client.transaction().create(trash);
  for (const r of detach) tx.patch(r.id, (p) => p.unset([`aiSceneItems[_ref=="${pid}"]`]));
  // ifRevisionId: an edit that lands after our read fails the whole move instead of being lost.
  if (published) tx.patch(pid, (p) => p.ifRevisionId(published._rev as string)).delete(pid);
  if (draft) tx.patch(toDraftId(pid), (p) => p.ifRevisionId(draft._rev as string)).delete(toDraftId(pid));
  try {
    await tx.commit({ visibility: 'sync' });
  } catch (err) {
    if ((err as { statusCode?: number }).statusCode === 409) {
      throw new Error('Belge başka yerde değişti veya yeni bir yerde kullanıldı; sayfayı yenileyip tekrar deneyin.');
    }
    throw err;
  }

  // A pending review would come back with a restore; best effort, the move itself already succeeded.
  try {
    await client.delete(reviewDocId(pid));
  } catch {
    /* no review doc, or the mock/client refused: nothing to clean up */
  }

  if (published) revalidateDocument(published);
  if (detach.some((r) => r.id === 'homeV2PageCopy')) revalidateDocument({ _type: 'homeV2PageCopy' });
  logActivity(actor, {
    action: 'trash',
    targetId: pid,
    targetType: type,
    label: trash.label,
    detail: detached.length ? 'Anasayfa AI sahnesinden de çıkarıldı.' : undefined,
  });
  return { trashId };
}

/** Deletes trash documents past their purgeAfter, 100 per transaction. Returns how many. */
export async function purgeExpiredTrash(now: Date): Promise<number> {
  const client = adminClient();
  let total = 0;
  for (let round = 0; round < 10; round++) {
    const ids = await client.fetch<string[]>(
      `*[_type == "adminTrash" && _id in path("admin.trash.*") && purgeAfter < $now][0...100]._id`,
      { now: now.toISOString() },
    );
    if (ids.length === 0) break;
    let tx = client.transaction();
    for (const id of ids) tx = tx.delete(id);
    await tx.commit({ visibility: 'sync' });
    total += ids.length;
    if (ids.length < 100) break;
  }
  return total;
}
