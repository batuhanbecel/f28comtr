import 'server-only';

import { adminClient } from './client';
import { assertDocId, toDraftId } from './docs';

/**
 * Raw `seo` value of a work as the editor should see it: the draft's value
 * when a draft exists (even when the draft cleared it), else the published
 * one. The module loaders (getAiWork / getProductionProject) do not read it.
 */
export async function getWorkSeoRaw(id: string, type: 'aiWork' | 'productionProject'): Promise<unknown> {
  const pid = assertDocId(id);
  return adminClient().fetch<unknown>(
    `select(
      count(*[_id == $draftId && _type == $type]) > 0 => *[_id == $draftId][0].seo,
      *[_id == $id && _type == $type][0].seo
    )`,
    { id: pid, draftId: toDraftId(pid), type },
  );
}
