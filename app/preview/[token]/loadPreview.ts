import 'server-only';

import { cache } from 'react';

import { adminClient } from '@/lib/admin/client';
import { resolveShareToken } from '@/lib/admin/share';
import type { ShareDocType } from '@/lib/admin/share.shared';

import {
  AI_WORK_PREVIEW_FIELDS,
  mapAiWorkPreview,
  mapPhotographerPreview,
  mapProductionPreview,
  PHOTOGRAPHER_PREVIEW_FIELDS,
  PRODUCTION_PREVIEW_FIELDS,
  type AiWorkPreview,
  type PhotographerPreview,
  type ProductionPreview,
} from './mappers';

/**
 * Loads exactly one document for a share token: its draft when there is
 * one, else the published copy. Uses the server-only admin client with the
 * raw perspective and an explicit `_id` + `_type` filter — never draft mode,
 * never a perspective that would show other drafts. References (credited
 * artists) resolve to their published documents.
 */

export type SharePreview =
  | { type: 'aiWork'; expiresAt: string; isDraft: boolean; doc: AiWorkPreview }
  | { type: 'productionProject'; expiresAt: string; isDraft: boolean; doc: ProductionPreview }
  | { type: 'photographer'; expiresAt: string; isDraft: boolean; doc: PhotographerPreview };

const FIELDS: Record<ShareDocType, string> = {
  aiWork: AI_WORK_PREVIEW_FIELDS,
  productionProject: PRODUCTION_PREVIEW_FIELDS,
  photographer: PHOTOGRAPHER_PREVIEW_FIELDS,
};

/** Fallback slug when the draft has none yet (same rule as the public aiWork mapper). */
const fallbackSlug = (id: string) => id.replace(/^aiWork-/, '');

/** Memoized per request: generateMetadata and the page share one lookup. */
export const loadSharePreview = cache(async (token: string): Promise<SharePreview | null> => {
  const share = await resolveShareToken(token);
  if (!share) return null;
  const { docId: id, docType: type, expiresAt } = share;
  const fields = FIELDS[type];

  let row: { draft: Record<string, unknown> | null; published: Record<string, unknown> | null } | null;
  try {
    row = await adminClient().fetch(
      `{
        "draft": *[_id == $draftId && _type == $type][0]${fields},
        "published": *[_id == $id && _type == $type][0]${fields}
      }`,
      { id, draftId: `drafts.${id}`, type },
    );
  } catch (e) {
    console.error('[preview] document load failed', e instanceof Error ? e.message : 'unknown');
    return null;
  }
  const raw = row?.draft ?? row?.published ?? null;
  if (!raw) return null;
  const isDraft = Boolean(row?.draft);

  switch (type) {
    case 'aiWork': {
      const doc = mapAiWorkPreview(raw, fallbackSlug(id));
      return doc ? { type, expiresAt, isDraft, doc } : null;
    }
    case 'productionProject': {
      const doc = mapProductionPreview(raw, id);
      return doc ? { type, expiresAt, isDraft, doc } : null;
    }
    case 'photographer': {
      const doc = mapPhotographerPreview(raw, id);
      return doc ? { type, expiresAt, isDraft, doc } : null;
    }
    default:
      return null;
  }
});
