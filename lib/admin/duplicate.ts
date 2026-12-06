import 'server-only';

import { randomUUID } from 'node:crypto';

import { orderRankAfter, orderRankBetween } from '@/sanity/lib/lexorank';
import { slugifyTr } from '@/sanity/lib/slugify';

import { logActivity } from './activity';
import { adminClient } from './client';
import { assertDocId, docLabel, getDocWithDraft, toDraftId } from './docs';
import {
  buildDuplicate,
  copySlugCandidates,
  DUPLICATE_RANKED_TYPES,
  DUPLICATE_SLUG_TYPES,
  isDuplicateType,
  pickFreeSlug,
  slugMaxFor,
  slugOf,
} from './duplicate.shared';
import type { ActivityAction } from './types';

type Actor = { id: string; name: string };

const DUPLICATE_ACTION: ActivityAction = 'duplicate';

/** A free "<slug>-kopya[-n]" for `type` (one query), random tail as the last resort. */
export async function freeCopySlug(type: string, base: string): Promise<string> {
  const max = slugMaxFor(type);
  const candidates = copySlugCandidates(base, undefined, max);
  const taken = await adminClient().fetch<string[]>(
    `*[_type == $type && slug.current in $candidates].slug.current`,
    { type, candidates },
  );
  const free = pickFreeSlug(candidates, taken ?? []);
  if (free) return free;
  const tail = `-${randomUUID().slice(0, 6)}`;
  return `${candidates[0].slice(0, max - tail.length)}${tail}`;
}

/** orderRank right after the source (before its next neighbour); end of the list when the source has none. */
export async function rankAfterSource(type: string, sourceId: string, sourceRank: unknown): Promise<string> {
  const client = adminClient();
  if (typeof sourceRank === 'string' && sourceRank) {
    const next = await client.fetch<string | null>(
      `*[_type == $type && defined(orderRank) && orderRank > $rank && !(_id in [$id, $draftId])] | order(orderRank asc)[0].orderRank`,
      { type, rank: sourceRank, id: sourceId, draftId: toDraftId(sourceId) },
    );
    try {
      return orderRankBetween(sourceRank, next ?? null);
    } catch {
      return orderRankAfter(sourceRank);
    }
  }
  const last = await client.fetch<string | null>(
    `*[_type == $type && defined(orderRank)] | order(orderRank desc)[0].orderRank`,
    { type },
  );
  return orderRankAfter(last ?? null);
}

/**
 * "Çoğalt": copies a document (draft over published) into a new draft
 * `drafts.<uuid>`. Title gets " (kopya)", slug a free "-kopya" variant,
 * orderRank a place right after the source; seoOverride leaves pageKey empty.
 * Nothing is published. Returns the new published id.
 */
export async function duplicateDocument(docId: string, type: string, actor: Actor): Promise<{ id: string; label: string }> {
  const pid = assertDocId(docId);
  if (!isDuplicateType(type)) throw new Error('Bu içerik çoğaltılamaz.');
  const { doc } = await getDocWithDraft<Record<string, unknown>>(pid);
  if (!doc) throw new Error('Belge bulunamadı');
  if (doc._type !== type) throw new Error('Belge türü uyuşmuyor');

  const newId = randomUUID();
  let slug: string | null = null;
  if (DUPLICATE_SLUG_TYPES.has(type)) {
    const base = slugOf(doc) ?? slugifyTr(docLabel(doc, type));
    slug = await freeCopySlug(type, base);
  }
  const orderRank = DUPLICATE_RANKED_TYPES.has(type) ? await rankAfterSource(type, pid, doc.orderRank) : null;

  const next = buildDuplicate(doc, type, newId, { slug, orderRank });
  await adminClient().transaction().create(next).commit({ visibility: 'sync' });

  const label = docLabel(next, type);
  logActivity(actor, {
    action: DUPLICATE_ACTION,
    targetId: newId,
    targetType: type,
    label,
    detail: `Kaynak: ${docLabel(doc, type)}`,
  });
  return { id: newId, label };
}
