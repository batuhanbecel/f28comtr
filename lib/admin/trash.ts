import 'server-only';

import { logActivity } from './activity';
import type { AdminUser } from './auth';
import { adminClient } from './client';
import { assertDocId, assertPrivateId, isSlugAvailable, revalidateDocument, toDraftId, type SanityDocBase } from './docs';
import { can, type Capability } from './permissions';
import { collectRefs } from './refs';
import { stripMissingRefs } from './restore.shared';
import type { TrashDoc } from './trashCore';

/**
 * Trash module (F3): list, restore and permanently delete `admin.trash.*`
 * documents created by trashCore.trashDocument. Restore never overwrites an
 * existing document; purge needs trash.purge.
 */

export interface TrashRow {
  _id: string;
  originalId: string;
  originalType: string;
  label: string;
  deletedAt: string;
  deletedBy: { id: string; name: string } | null;
  purgeAfter: string;
  hasPublished: boolean;
  hasDraft: boolean;
}

export interface RestoreResult {
  ok: true;
  warnings: string[];
  originalId: string;
  originalType: string;
  /** True when only a draft was restored (no published copy, or its slug was taken). */
  asDraft: boolean;
}

export const RESTORE_COLLISION_MESSAGE = 'Aynı kimlikte bir içerik zaten var; geri yüklenemedi.';
export const SLUG_DEMOTED_WARNING = 'Adres başka bir içerikte kullanılıyor; taslak olarak geri yüklendi.';
export const SCENE_WARNING = 'Anasayfa sahnesine yeniden eklemeniz gerekir.';
const RACE_MESSAGE = 'Bu öğe başka bir oturumda değişti veya geri yüklendi; sayfayı yenileyin.';
const FORBIDDEN = 'Bu işlem için yetkiniz yok.';
const PURGE_MAX = 200;
const TYPE_RE = /^[A-Za-z][A-Za-z0-9_.]{0,63}$/;

type Actor = Pick<AdminUser, 'id' | 'name' | 'role'>;

function requireCap(actor: Actor, cap: Capability): void {
  if (!actor || !can(actor.role, cap)) throw new Error(FORBIDDEN);
}

function isConflict(err: unknown): boolean {
  return (err as { statusCode?: number } | null)?.statusCode === 409;
}

export async function listTrash(opts: { type?: string } = {}): Promise<TrashRow[]> {
  const type = typeof opts.type === 'string' && TYPE_RE.test(opts.type) ? opts.type : null;
  const rows = await adminClient().fetch<TrashRow[]>(
    `*[_type == "adminTrash" && _id in path("admin.trash.*") && (!defined($type) || originalType == $type)] | order(deletedAt desc){
      _id, originalId, originalType, label, deletedAt, deletedBy, purgeAfter,
      "hasPublished": defined(published), "hasDraft": defined(draft)
    }`,
    { type },
  );
  return rows ?? [];
}

function parseCopy(json: unknown): SanityDocBase | null {
  if (json === null || json === undefined || json === '') return null;
  if (typeof json !== 'string') throw new Error('Çöp kaydı okunamadı.');
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    throw new Error('Çöp kaydı okunamadı.');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Çöp kaydı okunamadı.');
  return value as SanityDocBase;
}

function withoutSystem(doc: SanityDocBase): Record<string, unknown> {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { _id, _type, _rev, _createdAt, _updatedAt, ...rest } = doc;
  return rest;
}

function slugOf(doc: SanityDocBase | null): string | null {
  const s = (doc?.slug as { current?: unknown } | undefined)?.current;
  return typeof s === 'string' && s ? s : null;
}

/** Ids among `ids` that no longer exist (published documents and asset documents only). */
export async function findMissingIds(ids: string[]): Promise<Set<string>> {
  const unique = [...new Set(ids.filter((id) => typeof id === 'string' && id))];
  if (unique.length === 0) return new Set();
  const found = await adminClient().fetch<string[]>(`*[_id in $ids]._id`, { ids: unique });
  const have = new Set(found ?? []);
  return new Set(unique.filter((id) => !have.has(id)));
}

/**
 * Put a trashed document back: published + draft as they were, minus
 * references that no longer exist. Refuses when anything already uses the
 * id; demotes the published copy to a draft when its slug is taken.
 */
export async function restoreTrash(trashId: string, actor: Actor): Promise<RestoreResult> {
  requireCap(actor, 'trash.restore');
  const id = assertPrivateId(trashId, 'admin.trash.');
  const client = adminClient();
  const trash = await client.fetch<(TrashDoc & { _rev: string }) | null>(
    `*[_id == $id && _type == "adminTrash"][0]`,
    { id },
  );
  if (!trash) throw new Error('Çöpteki öğe bulunamadı; zaten geri yüklenmiş veya silinmiş olabilir.');

  const pid = assertDocId(trash.originalId);
  const type = trash.originalType;
  if (typeof type !== 'string' || !TYPE_RE.test(type)) throw new Error('Çöp kaydı okunamadı.');
  // Redirect rules need redirects.manage (admin+), not just trash.restore.
  if (type === 'redirect') requireCap(actor, 'redirects.manage');
  const draftId = toDraftId(pid);

  const existing = await client.fetch<number>(`count(*[_id in [$id, $draftId]])`, { id: pid, draftId });
  if (existing > 0) throw new Error(RESTORE_COLLISION_MESSAGE);

  let published = parseCopy(trash.published);
  let draft = parseCopy(trash.draft);
  if (!published && !draft) throw new Error('Çöp kaydında içerik yok.');

  const warnings: string[] = [];

  // References and assets deleted meanwhile would make Sanity reject the create.
  const collected = collectRefs([published, draft]);
  const candidates = [
    ...(Array.isArray(trash.refIds) ? trash.refIds : []),
    ...(Array.isArray(trash.assetRefs) ? trash.assetRefs : []),
    ...collected.refIds,
    ...collected.assetRefs,
  ].filter((r) => r !== pid && r !== draftId);
  const missing = await findMissingIds(candidates);
  if (missing.size > 0) {
    let removed = 0;
    if (published) {
      const r = stripMissingRefs(published, missing);
      published = r.value;
      removed += r.removed;
    }
    if (draft) {
      const r = stripMissingRefs(draft, missing);
      draft = r.value;
      removed += r.removed;
    }
    if (removed > 0) warnings.push(`${missing.size} referans artık yok, çıkarıldı.`);
  }

  let asDraft = !published;
  const pubSlug = slugOf(published);
  if (published && pubSlug && !(await isSlugAvailable(type, pubSlug, pid))) {
    // Never publish a duplicate address: keep the content as a draft only.
    draft = draft ?? published;
    published = null;
    asDraft = true;
    warnings.push(SLUG_DEMOTED_WARNING);
  } else if (!published && draft) {
    const draftSlug = slugOf(draft);
    if (draftSlug && !(await isSlugAvailable(type, draftSlug, pid))) {
      warnings.push('Taslağın adresi başka bir içerikte kullanılıyor; yayınlamadan önce değiştirin.');
    }
  }

  const tx = client.transaction();
  if (published) tx.create({ ...withoutSystem(published), _id: pid, _type: type });
  if (draft) tx.create({ ...withoutSystem(draft), _id: draftId, _type: type });
  // ifRevisionId: a concurrent restore or purge fails this one instead of duplicating it.
  tx.patch(id, (p) => p.ifRevisionId(trash._rev)).delete(id);
  try {
    await tx.commit({ visibility: 'sync' });
  } catch (err) {
    if (isConflict(err)) throw new Error(RACE_MESSAGE);
    throw err;
  }

  if (published) revalidateDocument({ _type: type, slug: published.slug });
  if (Array.isArray(trash.detached) && trash.detached.length > 0) warnings.push(SCENE_WARNING);

  logActivity(actor, {
    action: 'restore',
    targetId: pid,
    targetType: type,
    label: trash.label,
    detail: warnings.length ? warnings.join(' ') : undefined,
  });
  return { ok: true, warnings, originalId: pid, originalType: type, asDraft };
}

async function deleteTrashDocs(ids: string[]): Promise<void> {
  const client = adminClient();
  for (let i = 0; i < ids.length; i += 100) {
    let tx = client.transaction();
    for (const id of ids.slice(i, i + 100)) tx = tx.delete(id);
    await tx.commit({ visibility: 'sync' });
  }
}

/** Permanently delete trash documents (trash.purge). Returns how many were deleted. */
export async function purgeTrash(ids: string[], actor: Actor): Promise<{ purged: number }> {
  requireCap(actor, 'trash.purge');
  if (!Array.isArray(ids)) throw new Error('Geçersiz seçim.');
  const valid = [...new Set(ids.map((id) => assertPrivateId(id, 'admin.trash.')))];
  if (valid.length === 0) return { purged: 0 };
  if (valid.length > PURGE_MAX) throw new Error(`Tek seferde en fazla ${PURGE_MAX} öğe silinebilir.`);

  const found = await adminClient().fetch<{ _id: string; originalId: string; originalType: string; label: string }[]>(
    `*[_type == "adminTrash" && _id in $ids]{_id, originalId, originalType, label}`,
    { ids: valid },
  );
  if (!found || found.length === 0) return { purged: 0 };
  await deleteTrashDocs(found.map((d) => d._id));

  if (found.length <= 10) {
    for (const d of found) {
      logActivity(actor, { action: 'purge', targetId: d.originalId, targetType: d.originalType, label: d.label });
    }
  } else {
    logActivity(actor, {
      action: 'purge',
      label: `${found.length} öğe`,
      detail: found.map((d) => d.label).join(', '),
    });
  }
  return { purged: found.length };
}

/** Permanently delete everything in the trash (trash.purge). Returns how many were deleted. */
export async function emptyTrash(actor: Actor): Promise<{ purged: number }> {
  requireCap(actor, 'trash.purge');
  const client = adminClient();
  let total = 0;
  for (let round = 0; round < 20; round++) {
    const ids = await client.fetch<string[]>(`*[_type == "adminTrash" && _id in path("admin.trash.*")][0...100]._id`);
    if (!ids || ids.length === 0) break;
    await deleteTrashDocs(ids);
    total += ids.length;
    if (ids.length < 100) break;
  }
  if (total > 0) logActivity(actor, { action: 'purge', label: 'Çöp boşaltıldı', detail: `${total} öğe kalıcı olarak silindi.` });
  return { purged: total };
}
