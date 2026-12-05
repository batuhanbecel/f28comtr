import 'server-only';

import { istanbulDay, logActivity } from './activity';
import { adminClient } from './client';
import {
  ASSET_ID_RE,
  IN_TRASH_MESSAGE,
  IN_USE_MESSAGE,
  MEDIA_PAGE_SIZE,
  sanitizeMeta,
  type MediaDetail,
  type MediaFilter,
  type MediaMeta,
  type MediaPage,
  type MediaRow,
  type MediaSort,
} from './media.shared';
import type { BulkResult } from './types';

type Actor = Parameters<typeof logActivity>[0];

const NOT_ADMIN = '!(_id in path("admin.**"))';

const ORDER: Record<MediaSort, string> = {
  new: '_createdAt desc',
  old: '_createdAt asc',
  big: 'size desc, _createdAt desc',
};

const PROJECTION = `{_id,url,originalFilename,title,altText,description,size,mimeType,_createdAt,"w":metadata.dimensions.width,"h":metadata.dimensions.height,"uses":count(*[references(^._id) && ${NOT_ADMIN}])}`;

interface AssetRaw {
  _id: string;
  url?: string;
  originalFilename?: string;
  title?: string;
  altText?: string;
  description?: string;
  size?: number;
  mimeType?: string;
  _createdAt: string;
  w?: number;
  h?: number;
  uses?: number;
}

export function toRow(a: AssetRaw): MediaRow {
  return {
    id: a._id,
    url: a.url ?? '',
    filename: a.originalFilename || a._id,
    ...(a.title ? { title: a.title } : {}),
    ...(a.altText ? { altText: a.altText } : {}),
    ...(a.description ? { description: a.description } : {}),
    width: a.w ?? 0,
    height: a.h ?? 0,
    size: a.size ?? 0,
    mimeType: a.mimeType ?? '',
    createdAt: a._createdAt,
    ...(typeof a.uses === 'number' ? { uses: a.uses } : {}),
  };
}

/** First instant of the current Istanbul month (Istanbul is a fixed UTC+3). */
export function monthStartIso(now: Date = new Date()): string {
  return `${istanbulDay(now).slice(0, 7)}-01T00:00:00+03:00`;
}

export function buildFilter(filter: MediaFilter): string {
  switch (filter) {
    case 'unused':
      return `count(*[references(^._id) && ${NOT_ADMIN}]) == 0 && count(*[_type=="adminTrash" && ^._id in assetRefs]) == 0`;
    case 'noalt':
      return '!defined(altText)';
    case 'month':
      // dateTime() compares instants; a plain string compare mixes 'Z' and '+03:00'.
      return 'dateTime(_createdAt) >= dateTime($since)';
    default:
      return 'true';
  }
}

export async function listMedia(opts: {
  q?: string;
  filter?: MediaFilter;
  page?: number;
  sort?: MediaSort;
  pageSize?: number;
}): Promise<MediaPage> {
  const pageSize = Math.min(Math.max(1, Math.floor(opts.pageSize ?? MEDIA_PAGE_SIZE)), 100);
  const q = (opts.q ?? '').replace(/[*"\\]/g, ' ').trim().slice(0, 120);
  const filter = opts.filter ?? 'all';
  const sort = opts.sort ?? 'new';
  const page = Math.max(1, Math.floor(opts.page ?? 1));
  const from = (page - 1) * pageSize;
  const where = `_type=="sanity.imageAsset" && ($q == "" || originalFilename match $qm || title match $qm || altText match $qm) && (${buildFilter(filter)})`;
  const query = `{"items": *[${where}] | order(${ORDER[sort]}) [${from}...${from + pageSize}] ${PROJECTION}, "total": count(*[${where}])}`;
  const res = await adminClient().fetch<{ items: AssetRaw[]; total: number }>(query, {
    q,
    qm: q ? `${q}*` : '',
    since: monthStartIso(),
  });
  const total = res?.total ?? 0;
  return {
    rows: (res?.items ?? []).map(toRow),
    total,
    page,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
  };
}

interface DetailRaw extends AssetRaw {
  usedBy?: { _id: string; _type: string; label?: string }[];
  inTrash?: number;
}

export async function getMediaDetail(id: string): Promise<MediaDetail | null> {
  if (!ASSET_ID_RE.test(id)) return null;
  const doc = await adminClient().fetch<DetailRaw | null>(
    `*[_id==$id && _type=="sanity.imageAsset"][0]{_id,url,originalFilename,title,altText,description,size,mimeType,_createdAt,"w":metadata.dimensions.width,"h":metadata.dimensions.height,"usedBy":*[references(^._id) && ${NOT_ADMIN}]{_id,_type,"label":coalesce(brand + " — " + title, fullName, title, name, pageKey, _type)},"inTrash":count(*[_type=="adminTrash" && ^._id in assetRefs])}`,
    { id },
  );
  if (!doc) return null;
  // A document with a draft and a published copy counts once.
  const seen = new Map<string, { id: string; type: string; label: string }>();
  for (const u of doc.usedBy ?? []) {
    const pid = u._id.replace(/^drafts\./, '');
    if (!seen.has(pid)) seen.set(pid, { id: pid, type: u._type, label: u.label || u._type });
  }
  const usedBy = [...seen.values()];
  return { asset: { ...toRow(doc), uses: usedBy.length }, usedBy, inTrash: doc.inTrash ?? 0 };
}

export async function updateMeta(id: string, rawMeta: unknown, actor: Actor): Promise<MediaMeta> {
  if (!ASSET_ID_RE.test(id)) throw new Error('Geçersiz görsel.');
  const meta = sanitizeMeta(rawMeta);
  const set: Record<string, string> = {};
  const unset: string[] = [];
  for (const key of ['title', 'altText', 'description'] as const) {
    const v = meta[key];
    if (v === null) unset.push(key);
    else set[key] = v;
  }
  let patch = adminClient().patch(id);
  if (Object.keys(set).length) patch = patch.set(set);
  if (unset.length) patch = patch.unset(unset);
  try {
    await patch.commit();
  } catch (e) {
    if ((e as { statusCode?: number }).statusCode === 404) throw new Error('Görsel bulunamadı.');
    throw e;
  }
  logActivity(actor, { action: 'media_update', targetId: id, targetType: 'sanity.imageAsset' });
  return meta;
}

interface UsageCheck {
  uses: number;
  trash: number;
  exists: number;
  name?: string;
}

/** Throws a Turkish message when the asset is still referenced or kept in the trash. */
export async function deleteAsset(id: string, actor: Actor): Promise<void> {
  if (!ASSET_ID_RE.test(id)) throw new Error('Geçersiz görsel.');
  const client = adminClient();
  const check = await client.fetch<UsageCheck>(
    `{"uses":count(*[references($id) && ${NOT_ADMIN}]),"trash":count(*[_type=="adminTrash" && $id in assetRefs]),"exists":count(*[_id==$id && _type=="sanity.imageAsset"]),"name":*[_id==$id][0].originalFilename}`,
    { id },
  );
  if (!check || check.exists < 1) throw new Error('Görsel bulunamadı.');
  if (check.uses > 0) throw new Error(IN_USE_MESSAGE(check.uses));
  if (check.trash > 0) throw new Error(IN_TRASH_MESSAGE);
  try {
    await client.delete(id);
  } catch (e) {
    // Sanity answers 409 when a strong reference appeared meanwhile.
    if ((e as { statusCode?: number }).statusCode === 409) throw new Error(IN_USE_MESSAGE(1));
    throw e;
  }
  logActivity(actor, { action: 'media_delete', targetId: id, targetType: 'sanity.imageAsset', label: check.name });
}

export async function bulkDeleteUnused(ids: string[], actor: Actor): Promise<BulkResult> {
  const done: string[] = [];
  const failed: BulkResult['failed'] = [];
  for (const id of [...new Set(ids)]) {
    try {
      await deleteAsset(id, actor);
      done.push(id);
    } catch (e) {
      failed.push({ id, label: id, error: e instanceof Error ? e.message : 'Silinemedi.' });
    }
  }
  return { ok: failed.length === 0, done, failed };
}
