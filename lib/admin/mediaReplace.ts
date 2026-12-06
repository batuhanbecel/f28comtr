import 'server-only';

import { logActivity } from './activity';
import { assertCan, type AdminUser } from './auth';
import { adminClient } from './client';
import { CONFLICT_MESSAGE, revalidateDocument } from './docs';
import { ASSET_ID_RE, type ReplacePlan } from './media.shared';

export type { ReplacePlan };

/**
 * "Görseli değiştir": point every reference to one image asset at another.
 * Covers published documents and drafts (references() matches both), never
 * the private `admin.*` namespace (trash/snapshots keep the old asset, so it
 * stays protected from deletion while they exist). One transaction, each
 * patch guarded by the document's revision.
 */

/** Most documents one replacement may touch (one transaction). */
export const REPLACE_MAX_DOCS = 200;

const NOT_ADMIN = '!(_id in path("admin.**"))';
const FIELD_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const KEY_RE = /^[A-Za-z0-9_-]+$/;

interface RefDoc {
  _id: string;
  _rev: string;
  _type: string;
  slug?: unknown;
  pageKey?: unknown;
  [key: string]: unknown;
}

function child(base: string, field: string): string {
  return base ? `${base}.${field}` : field;
}

/**
 * Sanity patch paths of every `_ref` equal to `assetId` inside `value`
 * (e.g. `images[_key=="a1"].asset._ref`). Array items with a safe `_key` are
 * addressed by key, others by index. Pure: exported for tests.
 */
export function refPaths(value: unknown, assetId: string, base = ''): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((item, i) => {
      const key = item && typeof item === 'object' ? (item as { _key?: unknown })._key : undefined;
      const seg = typeof key === 'string' && KEY_RE.test(key) ? `[_key=="${key}"]` : `[${i}]`;
      return refPaths(item, assetId, `${base}${seg}`);
    });
  }
  if (!value || typeof value !== 'object') return [];
  const out: string[] = [];
  for (const [field, v] of Object.entries(value as Record<string, unknown>)) {
    if (field === '_ref') {
      if (v === assetId && base) out.push(child(base, '_ref'));
      continue;
    }
    // System fields (_id, _rev, _type, _key …) never hold references.
    if (field.startsWith('_') || !FIELD_RE.test(field)) continue;
    out.push(...refPaths(v, assetId, child(base, field)));
  }
  return out;
}

function assertAssetId(id: unknown, label: string): string {
  if (typeof id !== 'string' || !ASSET_ID_RE.test(id)) throw new Error(`Geçersiz ${label} görsel.`);
  return id;
}

async function referrers(oldId: string): Promise<RefDoc[]> {
  return adminClient().fetch<RefDoc[]>(`*[references($id) && ${NOT_ADMIN}][0...$max]`, {
    id: oldId,
    max: REPLACE_MAX_DOCS + 1,
  });
}

function summarize(docs: RefDoc[], oldId: string): ReplacePlan {
  const items = new Set(docs.map((d) => d._id.replace(/^drafts\./, '')));
  const refs = docs.reduce((n, d) => n + refPaths(d, oldId).length, 0);
  return { docs: docs.length, refs, items: items.size };
}

async function assertAssets(oldId: string, newId: string): Promise<{ old?: AssetMeta; next?: AssetMeta }> {
  if (oldId === newId) throw new Error('Yeni görsel eskisiyle aynı dosya. Farklı bir görsel seçin.');
  const found = await adminClient().fetch<{ old?: AssetMeta; next?: AssetMeta }>(
    `{"old": *[_id == $old && _type == "sanity.imageAsset"][0]{_id, originalFilename, title, altText, description},
      "next": *[_id == $replacement && _type == "sanity.imageAsset"][0]{_id, originalFilename, title, altText, description}}`,
    { old: oldId, replacement: newId },
  );
  if (!found?.old) throw new Error('Eski görsel bulunamadı.');
  if (!found?.next) throw new Error('Yeni görsel bulunamadı; yüklemeyi tekrarlayın.');
  return found;
}

interface AssetMeta {
  _id: string;
  originalFilename?: string;
  title?: string;
  altText?: string;
  description?: string;
}

/** What a replacement would change; nothing is written. */
export async function planReplace(oldRaw: unknown, newRaw: unknown, actor: AdminUser): Promise<ReplacePlan> {
  assertCan(actor, 'media.replace');
  const oldId = assertAssetId(oldRaw, 'eski');
  const newId = assertAssetId(newRaw, 'yeni');
  await assertAssets(oldId, newId);
  const docs = await referrers(oldId);
  if (docs.length > REPLACE_MAX_DOCS) throw new Error(`Bu görsel ${REPLACE_MAX_DOCS} belgeden fazlasında kullanılıyor; Studio’dan değiştirin.`);
  return summarize(docs, oldId);
}

/**
 * Re-point every reference. `expectedDocs` is the count the editor confirmed:
 * when it changed meanwhile nothing is written. The new asset inherits the old
 * one's title / alt text / description where it has none. Returns the plan
 * that was applied.
 */
export async function replaceAsset(
  oldRaw: unknown,
  newRaw: unknown,
  expectedDocs: unknown,
  actor: AdminUser,
): Promise<ReplacePlan> {
  assertCan(actor, 'media.replace');
  const oldId = assertAssetId(oldRaw, 'eski');
  const newId = assertAssetId(newRaw, 'yeni');
  const { old } = await assertAssets(oldId, newId);
  const docs = await referrers(oldId);
  if (docs.length > REPLACE_MAX_DOCS) throw new Error(`Bu görsel ${REPLACE_MAX_DOCS} belgeden fazlasında kullanılıyor; Studio’dan değiştirin.`);
  if (docs.length === 0) throw new Error('Bu görsel hiçbir içerikte kullanılmıyor; değiştirilecek bir şey yok.');
  if (docs.length !== expectedDocs) {
    throw new Error(`Kullanım sayısı değişti (şimdi ${docs.length} belge). Sayfayı yenileyip tekrar onaylayın.`);
  }
  const plan = summarize(docs, oldId);

  const tx = adminClient().transaction();
  let patched = 0;
  for (const doc of docs) {
    const paths = refPaths(doc, oldId);
    if (paths.length === 0) continue; // a reference under an unusual field name: left to Studio
    const set = Object.fromEntries(paths.map((p) => [p, newId]));
    tx.patch(doc._id, (p) => p.ifRevisionId(doc._rev).set(set));
    patched++;
  }
  if (patched === 0) throw new Error('Kullanımlar otomatik değiştirilemedi; Studio’dan değiştirin.');
  const inherit: Record<string, string> = {};
  for (const key of ['title', 'altText', 'description'] as const) {
    if (old?.[key]) inherit[key] = old[key]!;
  }
  if (Object.keys(inherit).length) tx.patch(newId, (p) => p.setIfMissing(inherit));
  try {
    await tx.commit();
  } catch (e) {
    const status = (e as { statusCode?: number }).statusCode;
    if (status === 409 || status === 412) throw new Error(CONFLICT_MESSAGE);
    throw e;
  }

  for (const doc of docs) {
    if (!doc._id.startsWith('drafts.')) revalidateDocument(doc);
  }
  logActivity(actor, {
    action: 'media_replace',
    targetId: newId,
    targetType: 'sanity.imageAsset',
    label: old?.originalFilename,
    detail: `Görsel değiştirildi: ${plan.items} içerikte ${plan.refs} kullanım yeni görsele taşındı (eski: ${oldId})`.slice(0, 300),
  });
  return plan;
}
