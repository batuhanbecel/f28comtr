import 'server-only';

import { revalidatePath } from 'next/cache';
import { after } from 'next/server';

import { pathsForDocument } from '@/lib/revalidatePaths';

import { logActivity, SYSTEM_ACTOR } from './activity';
import { adminClient } from './client';
import { reviewDocId } from './review.shared';
import { TYPE_LABELS } from './routes';
import { recordSnapshot } from './snapshots';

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

/** Who performed a write (AdminUser or SYSTEM_ACTOR fit structurally). */
export type DocActor = { id: string; name: string };

export const CONFLICT_MESSAGE = 'Belge başka yerde değişti, yeniden yükleyin.';

/** True for a plain published content id: not a draft, not the private `admin.` namespace, no `..`. */
export function isContentDocId(id: unknown): id is string {
  return (
    typeof id === 'string' && ID_RE.test(id) && !id.startsWith('drafts.') && !id.startsWith('admin.') && !id.includes('..')
  );
}

/** Reject anything that is not a plain published document id (input comes from the client). */
export function assertDocId(id: unknown): string {
  if (!isContentDocId(id)) throw new Error('Geçersiz belge kimliği');
  return id;
}

export type PrivateIdPrefix =
  | 'admin.user.'
  | 'admin.trash.'
  | 'admin.schedule.'
  | 'admin.msg.'
  | 'admin.snaps.'
  | 'admin.social.'
  | 'admin.igaccount.';
const PRIVATE_REST_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** Validate an admin-internal document id (`admin.trash.<uuid>` …) against its expected prefix. */
export function assertPrivateId(id: unknown, prefix: PrivateIdPrefix): string {
  if (typeof id !== 'string' || id.length > 128 || !id.startsWith(prefix) || id.includes('..')) {
    throw new Error('Geçersiz belge kimliği');
  }
  if (!PRIVATE_REST_RE.test(id.slice(prefix.length))) throw new Error('Geçersiz belge kimliği');
  return id;
}

function isConflict(err: unknown): boolean {
  return (err as { statusCode?: number } | null)?.statusCode === 409;
}

/** Human label of a content document, like the GROQ `coalesce(brand + " — " + title, fullName, title, name, pageKey)`. */
export function docLabel(doc: Record<string, unknown> | null | undefined, type?: string): string {
  const s = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  if (doc) {
    const brand = s(doc.brand);
    const title = s(doc.title);
    const label = (brand && title ? `${brand} — ${title}` : null) ?? s(doc.fullName) ?? title ?? brand ?? s(doc.name) ?? s(doc.pageKey) ?? (s(doc.from) ? `${s(doc.from)} → ${s(doc.to) ?? '—'}` : null);
    if (label) return label.slice(0, 200);
  }
  const t = type ?? (doc && typeof doc._type === 'string' ? doc._type : '');
  return TYPE_LABELS[t] ?? (t || 'Belge');
}

/** Schedules the publish snapshot after the response (direct call outside a request scope). Never throws. */
function snapshotLater(doc: SanityDocBase, actor: DocActor): void {
  try {
    after(() => recordSnapshot(doc, actor));
  } catch {
    void recordSnapshot(doc, actor);
  }
}

/**
 * Drops a pending review request (`admin.review.<pid>`, lib/admin/review.ts)
 * after publish/discard. Runs after the response; never throws.
 */
async function clearPendingReview(pid: string): Promise<void> {
  try {
    const client = adminClient();
    const id = reviewDocId(pid);
    if (!(await client.fetch<number>(`count(*[_id == $id])`, { id }))) return;
    await client.transaction().delete(id).commit({ visibility: 'async' });
  } catch (err) {
    console.error('[admin/docs] review clear failed', err instanceof Error ? err.message : 'unknown');
  }
}

function clearReviewLater(pid: string): void {
  try {
    after(() => clearPendingReview(pid));
  } catch {
    void clearPendingReview(pid);
  }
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

export async function publishDocument(id: string, type: string, actor?: DocActor): Promise<void> {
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
    if (isConflict(err)) throw new Error(CONFLICT_MESSAGE);
    throw err;
  }
  revalidateDocument(doc);
  const who = actor ?? SYSTEM_ACTOR;
  snapshotLater(doc, who);
  logActivity(who, { action: 'publish', targetId: pid, targetType: type, label: docLabel(doc, type) });
  clearReviewLater(pid);
}

/* ── Field-level publish (shared singletons) ─────────────────────────────── */

const META_KEYS = new Set(['_id', '_type', '_rev', '_createdAt', '_updatedAt']);

export interface FieldSelection {
  only?: string[];
  except?: string[];
}

/** Stable deep equality for JSON-like values (key order ignored). */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const bb = b as unknown[];
    return a.length === bb.length && a.every((v, i) => deepEqual(v, bb[i]));
  }
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  const ak = Object.keys(ao).filter((k) => ao[k] !== undefined);
  const bk = Object.keys(bo).filter((k) => bo[k] !== undefined);
  return ak.length === bk.length && ak.every((k) => Object.prototype.hasOwnProperty.call(bo, k) && deepEqual(ao[k], bo[k]));
}

function withoutMeta(doc: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(doc).filter(([k, v]) => !META_KEYS.has(k) && v !== undefined));
}

export interface MergedPublish {
  /** The published document after the merge (no _rev/_createdAt/_updatedAt). */
  next: SanityDocBase;
  /** Selected top-level fields whose draft value differs from published. */
  set: Record<string, unknown>;
  /** Selected top-level fields present in published but removed in the draft. */
  unset: string[];
  /** After the merge, the draft holds nothing that published lacks — it can be deleted. */
  draftNowEqual: boolean;
}

/**
 * Pure core of publishFields: copy only the selected top-level fields of the
 * draft onto the published document. `only` limits the fields, `except`
 * excludes fields (both may be combined). System keys are never touched.
 */
export function mergePublishedFields(
  published: SanityDocBase | null,
  draft: SanityDocBase,
  sel: FieldSelection,
): MergedPublish {
  const selected = (key: string) =>
    !META_KEYS.has(key) && (!sel.only || sel.only.includes(key)) && !(sel.except && sel.except.includes(key));
  const pub = published ? withoutMeta(published) : {};
  const dr = withoutMeta(draft);
  const next: Record<string, unknown> = { ...pub };
  const set: Record<string, unknown> = {};
  const unset: string[] = [];
  for (const key of new Set([...Object.keys(pub), ...Object.keys(dr)])) {
    if (!selected(key)) continue;
    if (key in dr) {
      next[key] = dr[key];
      if (!(key in pub) || !deepEqual(pub[key], dr[key])) set[key] = dr[key];
    } else if (key in pub) {
      delete next[key];
      unset.push(key);
    }
  }
  const pid = toPublishedId(published?._id ?? draft._id);
  const type = published?._type ?? draft._type;
  return {
    next: { _id: pid, _type: type, ...next } as SanityDocBase,
    set,
    unset,
    draftNowEqual: deepEqual(next, dr),
  };
}

/**
 * Publish only some top-level fields of a shared singleton draft (e.g. one
 * picker of productionPageCopy) and leave the rest of the draft unpublished.
 * The draft is removed only when nothing unpublished is left in it.
 */
export async function publishFields(docId: string, type: string, sel: FieldSelection, actor: DocActor): Promise<void> {
  const pid = assertDocId(docId);
  for (const key of [...(sel.only ?? []), ...(sel.except ?? [])]) if (!FIELD_RE.test(key)) throw new Error(`Geçersiz alan: ${key}`);
  const client = adminClient();
  const { published, draft } = await client.fetch<{ published: SanityDocBase | null; draft: SanityDocBase | null }>(
    `{"published": *[_id == $id][0], "draft": *[_id == $draftId][0]}`,
    { id: pid, draftId: toDraftId(pid) },
  );
  if (!draft) {
    if (!published) throw new Error('Belge bulunamadı');
    return; // Nothing to publish.
  }
  if (draft._type !== type || (published && published._type !== type)) throw new Error('Belge türü uyuşmuyor');

  const merged = mergePublishedFields(published, draft, sel);
  const changed = [...Object.keys(merged.set), ...merged.unset];
  if (published && changed.length === 0 && !merged.draftNowEqual) return; // Selected fields already live.

  const tx = client.transaction();
  // Fails the transaction when the draft changed after we read it.
  tx.patch(toDraftId(pid), (p) => p.ifRevisionId(draft._rev as string));
  if (published) {
    if (changed.length > 0) {
      tx.patch(pid, (p) => {
        let q = p.ifRevisionId(published._rev as string);
        if (Object.keys(merged.set).length > 0) q = q.set(merged.set);
        if (merged.unset.length > 0) q = q.unset(merged.unset);
        return q;
      });
    }
  } else {
    tx.create(merged.next);
  }
  if (merged.draftNowEqual) tx.delete(toDraftId(pid));
  try {
    await tx.commit({ visibility: 'sync' });
  } catch (err) {
    if (isConflict(err)) throw new Error(CONFLICT_MESSAGE);
    throw err;
  }
  if (changed.length === 0 && published) return; // Only the leftover draft was dropped.
  revalidateDocument(merged.next);
  snapshotLater(merged.next, actor);
  logActivity(actor, {
    action: 'publish',
    targetId: pid,
    targetType: type,
    label: docLabel(merged.next, type),
    detail: changed.length ? `Alanlar: ${changed.join(', ')}` : undefined,
  });
}

/* ── Unpublish & referrers ───────────────────────────────────────────────── */

export interface Referrer {
  id: string;
  type: string;
  label: string;
}

/** Documents (published or draft) that reference `id`, excluding itself, its draft and admin.** (max 20). */
export async function findReferrers(id: string): Promise<Referrer[]> {
  const pid = assertDocId(id);
  const rows = await adminClient().fetch<{ _id: string; _type: string; label?: string | null }[]>(
    `*[references($id) && !(_id in [$id, $draft]) && !(_id in path("admin.**"))]{_id, _type, "label": coalesce(brand + " — " + title, fullName, title, name, pageKey, _type)}[0...20]`,
    { id: pid, draft: toDraftId(pid) },
  );
  return rows.map((r) => ({
    id: r._id,
    type: r._type,
    label: !r.label || r.label === r._type ? (TYPE_LABELS[r._type] ?? r._type) : r.label,
  }));
}

/** "AI çalışma “Nike — Air”, Anasayfa" — one entry per document (draft and published twin merged). */
export function describeReferrers(refs: Referrer[]): string {
  const seen = new Set<string>();
  const parts: string[] = [];
  for (const r of refs) {
    const key = toPublishedId(r.id);
    if (seen.has(key)) continue;
    seen.add(key);
    const typeLabel = TYPE_LABELS[r.type] ?? r.type;
    parts.push(r.label === typeLabel ? typeLabel : `${typeLabel} “${r.label}”`);
  }
  return parts.join(', ');
}

/**
 * Take a document offline but keep it as a draft (WordPress "Taslağa çevir").
 * Refused while any document (published or draft) references it — Sanity
 * would reject the delete with 409.
 */
export async function unpublishDocument(id: string, type: string, actor: DocActor): Promise<void> {
  const pid = assertDocId(id);
  const client = adminClient();
  const { published, draft } = await client.fetch<{ published: SanityDocBase | null; draft: { _id: string; _type: string } | null }>(
    `{"published": *[_id == $id][0], "draft": *[_id == $draftId][0]{_id, _type}}`,
    { id: pid, draftId: toDraftId(pid) },
  );
  if (!published) throw new Error('Belge yayında değil.');
  if (published._type !== type || (draft && draft._type !== type)) throw new Error('Belge türü uyuşmuyor');

  // Strong references from drafts block the delete too (Sanity answers 409), so they count.
  const blocking = await findReferrers(pid);
  if (blocking.length > 0) throw new Error(`Önce şu yerlerden kaldırın: ${describeReferrers(blocking)}.`);

  try {
    await client
      .transaction()
      .createIfNotExists({ ...stripSystem(published), _id: toDraftId(pid) })
      .patch(pid, (p) => p.ifRevisionId(published._rev as string))
      .delete(pid)
      .commit({ visibility: 'sync' });
  } catch (err) {
    if (isConflict(err)) throw new Error(CONFLICT_MESSAGE);
    throw err;
  }
  revalidateDocument(published);
  logActivity(actor, { action: 'unpublish', targetId: pid, targetType: type, label: docLabel(published, type) });
}

export const DRAFT_ONLY_DISCARD_MESSAGE = 'Yayınlanmamış içerik taslak atılarak silinemez; çöpe taşıyın.';

/**
 * Drop the draft; the published version stays. Refused when no published
 * version exists — the draft is then the whole document, and content leaves
 * only through the trash (trashCore.trashDocument: 30-day restore, activity
 * log, content.trash). Singletons (page copy, site assets) may pass
 * `allowUnpublished` because they are never trashed.
 */
export async function discardDraft(
  id: string,
  type: string,
  opts: { allowUnpublished?: boolean } = {},
): Promise<{ deleted: boolean }> {
  const pid = assertDocId(id);
  const client = adminClient();
  const { draft, published } = await client.fetch<{ draft: { _type: string } | null; published: { _id: string } | null }>(
    `{"draft": *[_id == $draftId][0]{_type}, "published": *[_id == $id][0]{_id}}`,
    { id: pid, draftId: toDraftId(pid) },
  );
  if (!draft) return { deleted: false };
  if (draft._type !== type) throw new Error('Belge türü uyuşmuyor');
  if (!published && !opts.allowUnpublished) throw new Error(DRAFT_ONLY_DISCARD_MESSAGE);
  await client.delete(toDraftId(pid));
  clearReviewLater(pid);
  return { deleted: true };
}

/**
 * Drop every draft field except `keep` (reset to the published values). Used
 * by shared singletons where another module owns some fields (the Seçili
 * İşler pickers on the page-copy singletons): their unpublished picks stay.
 * The draft is deleted only when the kept fields equal published as well.
 */
export async function discardDraftExcept(id: string, type: string, keep: string[]): Promise<{ deleted: boolean }> {
  const pid = assertDocId(id);
  const client = adminClient();
  const { published, draft } = await client.fetch<{ published: SanityDocBase | null; draft: SanityDocBase | null }>(
    `{"published": *[_id == $id][0], "draft": *[_id == $draftId][0]}`,
    { id: pid, draftId: toDraftId(pid) },
  );
  if (!draft) return { deleted: false };
  if (draft._type !== type || (published && published._type !== type)) throw new Error('Belge türü uyuşmuyor');
  const pub = (published ?? {}) as Record<string, unknown>;
  const dr = draft as Record<string, unknown>;
  const keptDiffers = keep.some((k) => !deepEqual(pub[k] ?? null, dr[k] ?? null));
  if (!keptDiffers) {
    await client.delete(toDraftId(pid));
    return { deleted: true };
  }
  const reset: Record<string, unknown> = {};
  for (const key of new Set([...Object.keys(dr), ...Object.keys(pub)])) {
    if (META_KEYS.has(key) || keep.includes(key) || !FIELD_RE.test(key)) continue;
    reset[key] = pub[key] ?? null;
  }
  if (Object.keys(reset).length > 0) await saveDraftFields(pid, type, reset);
  return { deleted: false };
}

/**
 * Delete draft and published version permanently. Internal only: module
 * actions move documents to the trash (trashCore.trashDocument) instead.
 */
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
