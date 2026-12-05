import 'server-only';

import { revalidatePath } from 'next/cache';

import { pathsForDocument } from '@/lib/revalidatePaths';

import { adminClient } from './client';

/**
 * Draft workflow for the custom panel, mirroring Studio: edits go to
 * "drafts.<id>" as field-level patches, Publish copies the draft over the
 * published document and removes the draft in one transaction.
 */

export interface SanityDocBase {
  _id: string;
  _type: string;
  _rev?: string;
  _createdAt?: string;
  _updatedAt?: string;
  [key: string]: unknown;
}

export interface DocWithDraft<T> {
  /** Draft over published — what the editor shows. */
  doc: (T & SanityDocBase) | null;
  published: (T & SanityDocBase) | null;
  hasDraft: boolean;
  isPublished: boolean;
}

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const FIELD_RE = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

export const toDraftId = (id: string) => (id.startsWith('drafts.') ? id : `drafts.${id}`);
export const toPublishedId = (id: string) => id.replace(/^drafts\./, '');

/** Reject anything that is not a plain published document id (input comes from the client). */
export function assertDocId(id: unknown): string {
  if (typeof id !== 'string' || !ID_RE.test(id) || id.startsWith('drafts.')) {
    throw new Error('Geçersiz belge kimliği');
  }
  return id;
}

function stripSystem<T extends SanityDocBase>(doc: T): SanityDocBase {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { _rev, _updatedAt, _createdAt, ...rest } = doc;
  return rest as unknown as SanityDocBase;
}

export async function getDocWithDraft<T>(id: string): Promise<DocWithDraft<T>> {
  const pid = assertDocId(id);
  const { published, draft } = await adminClient().fetch<{
    published: (T & SanityDocBase) | null;
    draft: (T & SanityDocBase) | null;
  }>(`{"published": *[_id == $id][0], "draft": *[_id == $draftId][0]}`, { id: pid, draftId: toDraftId(pid) });
  return { doc: draft ?? published, published, hasDraft: Boolean(draft), isPublished: Boolean(published) };
}

/**
 * Write `fields` into the draft. Creates the draft from the published
 * document first when needed. Empty values (undefined / null / "") are
 * unset. Only top-level keys are touched, so two editors or modules saving
 * different fields never overwrite each other.
 */
export async function saveDraftFields(
  id: string,
  type: string,
  fields: Record<string, unknown>,
): Promise<{ savedAt: string }> {
  const pid = assertDocId(id);
  const client = adminClient();
  const set: Record<string, unknown> = {};
  const unset: string[] = [];
  for (const [key, value] of Object.entries(fields)) {
    if (!FIELD_RE.test(key)) throw new Error(`Geçersiz alan: ${key}`);
    if (value === undefined || value === null || value === '') unset.push(key);
    else set[key] = value;
  }

  const { published, draft } = await client.fetch<{ published: SanityDocBase | null; draft: SanityDocBase | null }>(
    `{"published": *[_id == $id][0], "draft": *[_id == $draftId][0]{_id, _type}}`,
    { id: pid, draftId: toDraftId(pid) },
  );
  for (const existing of [published, draft]) {
    if (existing && existing._type !== type) throw new Error('Belge türü uyuşmuyor');
  }

  const base: SanityDocBase = published
    ? { ...stripSystem(published), _id: toDraftId(pid) }
    : { _id: toDraftId(pid), _type: type };

  const tx = client.transaction().createIfNotExists(base);
  if (Object.keys(set).length > 0 || unset.length > 0) {
    tx.patch(toDraftId(pid), (patch) => {
      let p = patch;
      if (Object.keys(set).length > 0) p = p.set(set);
      if (unset.length > 0) p = p.unset(unset);
      return p;
    });
  }
  await tx.commit({ visibility: 'sync' });
  return { savedAt: new Date().toISOString() };
}

/**
 * Patch fields on the published document AND its draft directly (whichever
 * exist), bypassing the draft step. For meta fields such as orderRank that
 * should apply immediately, like Studio's orderable list does.
 */
export async function patchLive(id: string, type: string, fields: Record<string, unknown>): Promise<void> {
  const pid = assertDocId(id);
  for (const key of Object.keys(fields)) if (!FIELD_RE.test(key)) throw new Error(`Geçersiz alan: ${key}`);
  const client = adminClient();
  const existing = await client.fetch<{ _id: string; _type: string; slug?: string }[]>(
    `*[_id in [$id, $draftId]]{_id, _type, "slug": slug.current}`,
    { id: pid, draftId: toDraftId(pid) },
  );
  if (existing.length === 0) throw new Error('Belge bulunamadı');
  if (existing.some((d) => d._type !== type)) throw new Error('Belge türü uyuşmuyor');
  const tx = client.transaction();
  for (const d of existing) tx.patch(d._id, (p) => p.set(fields));
  await tx.commit({ visibility: 'sync' });
  if (existing.some((d) => d._id === pid)) revalidateDocument({ _type: type, slug: existing[0].slug });
}

export async function publishDocument(id: string, type: string): Promise<void> {
  const pid = assertDocId(id);
  const client = adminClient();
  const { draft, published } = await client.fetch<{ draft: SanityDocBase | null; published: SanityDocBase | null }>(
    `{"draft": *[_id == $draftId][0], "published": *[_id == $id][0]{_id, _type}}`,
    { id: pid, draftId: toDraftId(pid) },
  );
  if (!draft) {
    if (!published) throw new Error('Belge bulunamadı');
    return; // Nothing to publish.
  }
  if (draft._type !== type || (published && published._type !== type)) throw new Error('Belge türü uyuşmuyor');
  const doc = { ...stripSystem(draft), _id: pid };
  try {
    // ifRevisionId fails the whole transaction when the draft changed after we read it.
    await client
      .transaction()
      .patch(toDraftId(pid), (p) => p.ifRevisionId(draft._rev as string))
      .createOrReplace(doc)
      .delete(toDraftId(pid))
      .commit({ visibility: 'sync' });
  } catch (err) {
    if ((err as { statusCode?: number }).statusCode === 409) {
      throw new Error('Belge başka yerde değişti, yeniden yükleyin.');
    }
    throw err;
  }
  revalidateDocument(doc);
}

/** Drop the draft; the published version (if any) stays. */
export async function discardDraft(id: string, type: string): Promise<{ deleted: boolean }> {
  const pid = assertDocId(id);
  const client = adminClient();
  const draft = await client.fetch<{ _type: string } | null>(`*[_id == $draftId][0]{_type}`, {
    draftId: toDraftId(pid),
  });
  if (!draft) return { deleted: false };
  if (draft._type !== type) throw new Error('Belge türü uyuşmuyor');
  await client.delete(toDraftId(pid));
  return { deleted: true };
}

/** Delete draft and published version. */
export async function deleteDocument(id: string, type: string): Promise<void> {
  const pid = assertDocId(id);
  const client = adminClient();
  const existing = await client.fetch<{ _id: string; _type: string; slug?: string }[]>(
    `*[_id in [$id, $draftId]]{_id, _type, "slug": slug.current}`,
    { id: pid, draftId: toDraftId(pid) },
  );
  if (existing.some((d) => d._type !== type)) throw new Error('Belge türü uyuşmuyor');
  if (existing.length === 0) return;
  const tx = client.transaction();
  for (const d of existing) tx.delete(d._id);
  await tx.commit({ visibility: 'sync' });
  if (existing.some((d) => d._id === pid)) revalidateDocument({ _type: type, slug: existing[0].slug });
}

export interface UploadedImage {
  assetId: string;
  url: string;
  width: number | null;
  height: number | null;
}

export async function uploadImage(data: Buffer, filename: string, contentType: string): Promise<UploadedImage> {
  const asset = await adminClient().assets.upload('image', data, { filename, contentType });
  const dims = (asset.metadata as { dimensions?: { width?: number; height?: number } } | undefined)?.dimensions;
  return { assetId: asset._id, url: asset.url, width: dims?.width ?? null, height: dims?.height ?? null };
}

/** Is `slug` free for `type`, ignoring the document `id` (and its draft)? */
export async function isSlugAvailable(type: string, slug: string, id: string): Promise<boolean> {
  const pid = toPublishedId(id);
  const taken = await adminClient().fetch<number>(
    `count(*[_type == $type && slug.current == $slug && !(_id in [$id, $draftId])])`,
    { type, slug, id: pid, draftId: toDraftId(pid) },
  );
  return taken === 0;
}

/** Refresh the public pages that render a document (lib/revalidatePaths). */
export function revalidateDocument(doc: { _type: string; slug?: unknown; pageKey?: unknown }): void {
  const slug =
    typeof doc.slug === 'string'
      ? doc.slug
      : (doc.slug as { current?: string } | undefined)?.current;
  const pageKey = typeof doc.pageKey === 'string' ? doc.pageKey : undefined;
  for (const path of pathsForDocument({ _type: doc._type, slug, pageKey })) {
    if (path.includes('[')) revalidatePath(path, 'page');
    else revalidatePath(path);
  }
}
