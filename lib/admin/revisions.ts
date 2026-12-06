import 'server-only';

import { apiVersion, dataset, projectId } from '@/sanity/env';

import { logActivity } from './activity';
import type { AdminUser } from './auth';
import { adminClient } from './client';
import { assertDocId, docLabel, isContentDocId, isSlugAvailable, saveDraftFields, toDraftId, type SanityDocBase } from './docs';
import { can } from './permissions';
import { collectRefs } from './refs';
import { restorableFields, restoreCapability, stripMissingRefs } from './restore.shared';
import { pickerFieldsFor } from './selectedWorks.shared';
import { snapshotsDocId, type SnapshotsDoc } from './snapshots';
import { findMissingIds } from './trash';

/**
 * Revisions (F3): Sanity History API transactions for a document and its
 * draft, merged with the panel's own publish snapshots (admin.snaps.<pid>).
 * Restoring writes the DRAFT only (saveDraftFields) and never publishes.
 */

export const HISTORY_ERROR = 'Sanity geçmişine ulaşılamadı.';

/** Document types with a revisions page. */
export const REVISION_TYPES = [
  'aiWork',
  'photographer',
  'productionProject',
  'seoOverride',
  'aiPoweredPageCopy',
  'homeV2PageCopy',
  'productionPageCopy',
  'contactPageCopy',
  'aboutPageCopy',
  'siteAssets',
] as const;
export type RevisionDocType = (typeof REVISION_TYPES)[number];

export function isRevisionType(value: unknown): value is RevisionDocType {
  return typeof value === 'string' && (REVISION_TYPES as readonly string[]).includes(value);
}
const HISTORY_TIMEOUT_MS = 8_000;
const REV_RE = /^[A-Za-z0-9_-]{1,64}$/;
const FIELD_RE = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

export type RevisionSource = 'Panel' | 'Studio';
export type RevisionTarget = 'Yayın' | 'Taslak';

export interface HistoryRevision {
  kind: 'history';
  rev: string;
  at: string;
  source: RevisionSource;
  target: RevisionTarget;
  /** Document whose state this revision describes: the published id or its draft id. */
  docId: string;
}

export interface SnapshotRevision {
  kind: 'snapshot';
  at: string;
  by: { id: string; name: string };
  index: number;
  key: string;
}

export type RevisionItem = HistoryRevision | SnapshotRevision;

export interface RevisionList {
  history: HistoryRevision[];
  snapshots: SnapshotRevision[];
  /** Both lists merged, newest first. */
  items: RevisionItem[];
  historyError?: string;
}

export type RevisionSourceRef = { kind: 'history'; docId: string; rev: string } | { kind: 'snapshot'; index: number; key?: string };

type Actor = Pick<AdminUser, 'id' | 'name' | 'role'>;

function token(): string {
  const t = process.env.SANITY_API_WRITE_TOKEN;
  if (!t) throw new Error('SANITY_API_WRITE_TOKEN tanımlı değil — panel yazamaz.');
  return t;
}

const apiBase = () => `https://${projectId}.api.sanity.io/v${apiVersion}`;

/** GET on the History API with the server token (never cached, 8 s timeout). */
export async function historyFetch(path: string, query: Record<string, string>): Promise<Response> {
  const qs = new URLSearchParams(query).toString();
  return fetch(`${apiBase()}/data/history/${dataset}/${path}?${qs}`, {
    headers: { Authorization: `Bearer ${token()}` },
    cache: 'no-store',
    signal: AbortSignal.timeout(HISTORY_TIMEOUT_MS),
  });
}

let tokenUserId: string | null = null;

/** Sanity user id behind the write token (memoized on success only). Null when unknown. */
export async function getTokenUserId(): Promise<string | null> {
  if (tokenUserId) return tokenUserId;
  try {
    const res = await fetch(`${apiBase()}/users/me`, {
      headers: { Authorization: `Bearer ${token()}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(HISTORY_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { id?: unknown };
    if (typeof body?.id === 'string' && body.id) tokenUserId = body.id;
    return tokenUserId;
  } catch {
    return null;
  }
}

/** Test hook: forget the memoized token user. */
export function resetTokenUserCache(): void {
  tokenUserId = null;
}

/** Pure: NDJSON transactions → revisions (newest first as delivered). Bad lines are skipped. */
export function parseTransactions(ndjson: string, pid: string, panelUserId: string | null): HistoryRevision[] {
  const out: HistoryRevision[] = [];
  const draftId = toDraftId(pid);
  for (const line of ndjson.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let tx: { id?: unknown; timestamp?: unknown; author?: unknown; documentIDs?: unknown };
    try {
      tx = JSON.parse(trimmed);
    } catch {
      continue;
    }
    if (typeof tx?.id !== 'string' || !REV_RE.test(tx.id) || typeof tx.timestamp !== 'string') continue;
    const ids = Array.isArray(tx.documentIDs) ? tx.documentIDs.filter((d): d is string => typeof d === 'string') : [];
    const published = ids.includes(pid);
    if (!published && !ids.includes(draftId)) continue;
    out.push({
      kind: 'history',
      rev: tx.id,
      at: tx.timestamp,
      source: panelUserId && tx.author === panelUserId ? 'Panel' : 'Studio',
      target: published ? 'Yayın' : 'Taslak',
      docId: published ? pid : draftId,
    });
  }
  return out;
}

/** Pure: merge history and snapshots, newest first. */
export function mergeRevisions(history: HistoryRevision[], snapshots: SnapshotRevision[]): RevisionItem[] {
  const time = (s: string) => {
    const t = Date.parse(s);
    return Number.isFinite(t) ? t : 0;
  };
  return [...history, ...snapshots].sort((a, b) => time(b.at) - time(a.at));
}

async function loadSnapshots(pid: string): Promise<SnapshotsDoc | null> {
  return adminClient().fetch<SnapshotsDoc | null>(`*[_id == $id && _type == "adminSnapshots"][0]{_id, docId, docType, items}`, {
    id: snapshotsDocId(pid),
  });
}

/** History API revisions of `pid` and its draft plus the panel's publish snapshots. History failures degrade to snapshots only. */
export async function listRevisions(pid: string): Promise<RevisionList> {
  const id = assertDocId(pid);
  const [historyResult, snapsResult] = await Promise.allSettled([
    (async () => {
      const [res, panelUserId] = await Promise.all([
        historyFetch(`transactions/${id},${toDraftId(id)}`, { excludeContent: 'true', reverse: 'true', limit: '100' }),
        getTokenUserId(),
      ]);
      if (!res.ok) throw new Error(`history ${res.status}`);
      return parseTransactions(await res.text(), id, panelUserId);
    })(),
    loadSnapshots(id),
  ]);

  let history: HistoryRevision[] = [];
  let historyError: string | undefined;
  if (historyResult.status === 'fulfilled') history = historyResult.value;
  else {
    historyError = HISTORY_ERROR;
    console.warn('[admin/revisions] history unavailable', historyResult.reason instanceof Error ? historyResult.reason.message : 'unknown');
  }

  let snapshots: SnapshotRevision[] = [];
  if (snapsResult.status === 'fulfilled') {
    const items = snapsResult.value?.items;
    if (Array.isArray(items)) {
      snapshots = items
        .map((item, index): SnapshotRevision | null =>
          item && typeof item.at === 'string'
            ? { kind: 'snapshot', at: item.at, by: item.by ?? { id: '', name: '' }, index, key: String(item._key ?? index) }
            : null,
        )
        .filter((s): s is SnapshotRevision => s !== null);
    }
  } else {
    console.error('[admin/revisions] snapshots unavailable', snapsResult.reason instanceof Error ? snapsResult.reason.message : 'unknown');
  }

  return { history, snapshots, items: mergeRevisions(history, snapshots), historyError };
}

function validRevisionDocId(docId: unknown): string {
  if (typeof docId !== 'string') throw new Error('Geçersiz belge kimliği');
  const pid = assertDocId(docId.replace(/^drafts\./, ''));
  return docId.startsWith('drafts.') ? toDraftId(pid) : pid;
}

/** The document `docId` as of revision `rev` (History API), or null when it did not exist then. */
export async function getRevision(docId: string, rev: string): Promise<SanityDocBase | null> {
  const id = validRevisionDocId(docId);
  if (typeof rev !== 'string' || !REV_RE.test(rev)) throw new Error('Geçersiz sürüm.');
  let res: Response;
  try {
    res = await historyFetch(`documents/${id}`, { revision: rev });
  } catch {
    throw new Error(HISTORY_ERROR);
  }
  if (!res.ok) throw new Error(HISTORY_ERROR);
  const body = (await res.json().catch(() => null)) as { documents?: unknown[] } | null;
  const doc = Array.isArray(body?.documents) ? body.documents[0] : null;
  return doc && typeof doc === 'object' ? (doc as SanityDocBase) : null;
}

/** Published copy `index` (optionally pinned by `_key`) from the panel's snapshots, or null. */
export async function getSnapshot(pid: string, index: number, key?: string): Promise<{ doc: SanityDocBase; at: string } | null> {
  const id = assertDocId(pid);
  const snaps = await loadSnapshots(id);
  const items = Array.isArray(snaps?.items) ? snaps.items : [];
  let item = Number.isInteger(index) && index >= 0 ? items[index] : undefined;
  // A publish in between shifts indexes: the key wins when given.
  if (key && item?._key !== key) item = items.find((i) => i?._key === key);
  if (!item || typeof item.data !== 'string') return null;
  try {
    const doc = JSON.parse(item.data) as SanityDocBase;
    return doc && typeof doc === 'object' ? { doc, at: item.at } : null;
  } catch {
    return null;
  }
}

/** Resolve a revision reference to its document content (null when it has none). */
export async function loadRevisionDoc(pid: string, source: RevisionSourceRef): Promise<SanityDocBase | null> {
  if (source.kind === 'history') {
    const docId = validRevisionDocId(source.docId);
    if (docId.replace(/^drafts\./, '') !== pid) throw new Error('Sürüm bu belgeye ait değil.');
    return getRevision(docId, source.rev);
  }
  const snap = await getSnapshot(pid, source.index, source.key);
  return snap?.doc ?? null;
}

const REF_LABELS_MAX = 100;

/**
 * Human labels for the documents a revision diff references (artists,
 * clients …), published copy first, then the draft. Private `admin.` ids and
 * malformed ids are skipped; failures degrade to an empty map (the diff then
 * shows ids).
 */
export async function resolveRefLabels(ids: readonly string[]): Promise<Record<string, string>> {
  const clean = [...new Set(ids)].filter((id) => isContentDocId(id)).slice(0, REF_LABELS_MAX);
  if (clean.length === 0) return {};
  try {
    const rows = await adminClient().fetch<{ _id: string; _type: string; [k: string]: unknown }[] | null>(
      `*[(_id in $ids || _id in $draftIds) && !(_id in path("admin.**"))]{_id, _type, brand, title, fullName, name, pageKey}`,
      { ids: clean, draftIds: clean.map(toDraftId) },
    );
    const published: Record<string, string> = {};
    const drafts: Record<string, string> = {};
    for (const row of rows ?? []) {
      if (typeof row?._id !== 'string') continue;
      const isDraft = row._id.startsWith('drafts.');
      (isDraft ? drafts : published)[row._id.replace(/^drafts\./, '')] = docLabel(row, row._type);
    }
    return { ...drafts, ...published };
  } catch (e) {
    console.warn('[admin/revisions] reference labels unavailable', e instanceof Error ? e.message : 'unknown');
    return {};
  }
}

/**
 * Write a past version into the draft of `pid`. References that no longer
 * exist are dropped, orderRank is never reverted, a slug taken by another
 * document keeps the current slug. Nothing is published.
 *
 * Needs `revisions.restore` plus the capability that edits the type
 * (restoreCapability). On the page-copy singletons the Seçili İşler picker
 * fields are left alone — they belong to that module and its own publish.
 */
export async function restoreRevision(
  pid: string,
  type: string,
  source: RevisionSourceRef,
  actor: Actor,
): Promise<{ ok: true; warnings: string[] }> {
  if (!actor || !can(actor.role, 'revisions.restore')) throw new Error('Bu işlem için yetkiniz yok.');
  if (!isRevisionType(type)) throw new Error('Bu içerik türünün geçmişi yok.');
  if (!can(actor.role, restoreCapability(type))) throw new Error('Bu içerik türünü düzenleme yetkiniz yok.');
  const id = assertDocId(pid);
  const client = adminClient();
  const { published, draft } = await client.fetch<{ published: SanityDocBase | null; draft: SanityDocBase | null }>(
    `{"published": *[_id == $id][0], "draft": *[_id == $draftId][0]}`,
    { id, draftId: toDraftId(id) },
  );
  if (!published && !draft) throw new Error('Belge bulunamadı');
  if ((published && published._type !== type) || (draft && draft._type !== type)) throw new Error('Belge türü uyuşmuyor');

  const revision = await loadRevisionDoc(id, source);
  if (!revision) throw new Error('Bu sürümde belge içeriği yok (o anda silinmiş olabilir).');
  if (revision._type !== type) throw new Error('Sürüm türü uyuşmuyor');

  const warnings: string[] = [];
  const refs = collectRefs(revision);
  const missing = await findMissingIds(
    [...refs.refIds, ...refs.assetRefs].filter((r) => r !== id && r !== toDraftId(id)),
  );
  const stripped = stripMissingRefs(revision, missing);
  if (stripped.removed > 0) warnings.push(`${missing.size} referans artık yok, çıkarıldı.`);

  const current = draft ?? published;
  const fields = restorableFields(stripped.value, current);
  for (const key of Object.keys(fields)) if (!FIELD_RE.test(key)) delete fields[key];
  for (const key of pickerFieldsFor(id)) delete fields[key];

  const revSlug = (fields.slug as { current?: unknown } | null | undefined)?.current;
  const currentSlug = current?.slug as { current?: unknown } | undefined;
  if (typeof revSlug === 'string' && revSlug && revSlug !== currentSlug?.current && !(await isSlugAvailable(type, revSlug, id))) {
    if (currentSlug && typeof currentSlug.current === 'string') fields.slug = currentSlug;
    else delete fields.slug;
    warnings.push('Adres başka bir içerikte kullanılıyor; mevcut adres korundu.');
  }

  await saveDraftFields(id, type, fields);

  logActivity(actor, {
    action: 'revision_restore',
    targetId: id,
    targetType: type,
    label: docLabel(current ?? revision, type),
    detail: [source.kind === 'history' ? 'Sanity geçmişinden' : 'Yayın kopyasından', ...warnings].join(' '),
  });
  return { ok: true, warnings };
}
