import 'server-only';

import { adminClient } from '@/lib/admin/client';
import { getDocWithDraft } from '@/lib/admin/docs';
import { pageFormValues, type PageField } from '@/lib/admin/pageFields';
import { docStatus, type DocStatus } from '@/lib/admin/types';

export interface SingletonData {
  form: Record<string, unknown>;
  status: DocStatus;
  exists: boolean;
  updatedAt: string | null;
}

/** Singleton document (draft over published) as editor form values; `_id` equals the type. */
export async function getSingleton(type: string, fields: PageField[]): Promise<SingletonData> {
  const { doc, hasDraft, isPublished } = await getDocWithDraft<Record<string, unknown>>(type);
  const ok = doc && doc._type === type ? doc : null;
  return {
    form: pageFormValues(fields, ok),
    status: ok ? docStatus(hasDraft, isPublished) : 'draft',
    exists: Boolean(ok),
    updatedAt: ok?._updatedAt ?? null,
  };
}

export interface SingletonSummary {
  status: DocStatus | 'missing';
  updatedAt: string | null;
}

/** Status + last change for several singletons in one query. */
export async function getSingletonSummaries(types: string[]): Promise<Record<string, SingletonSummary>> {
  const rows = await adminClient().fetch<{ _id: string; _updatedAt: string }[]>(
    `*[_id in $ids]{_id, _updatedAt}`,
    { ids: types.flatMap((t) => [t, `drafts.${t}`]) },
  );
  const out: Record<string, SingletonSummary> = {};
  for (const t of types) {
    const draft = rows.find((r) => r._id === `drafts.${t}`);
    const pub = rows.find((r) => r._id === t);
    const row = draft ?? pub;
    out[t] = row
      ? { status: docStatus(Boolean(draft), Boolean(pub)), updatedAt: row._updatedAt }
      : { status: 'missing', updatedAt: null };
  }
  return out;
}

