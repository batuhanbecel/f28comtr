import 'server-only';

import { randomUUID } from 'node:crypto';

import {
  checkRedirect,
  normalizeRedirectFrom,
  REDIRECT_TYPE,
  sanitizeRedirectInput,
  siteHostsFor,
  type RedirectFieldErrors,
  type RedirectInput,
  type RedirectRule,
} from '@/lib/redirects.shared';
import { getSiteUrl } from '@/lib/siteUrl';

import { logActivity } from './activity';
import { adminClient } from './client';
import { assertDocId, type DocActor } from './docs';
import { trashDocument } from './trashCore';
import type { BulkResult } from './types';

/**
 * /admin/redirects data. Redirects are written straight to the published
 * document (the proxy reads published only; Studio edits stay drafts until
 * published there, and this list ignores them). Creates/edits log as `publish`, disabling as `unpublish`, delete
 * goes through trashDocument (which logs `trash`). No revalidation: proxy.ts
 * picks changes up within its 60 s cache window.
 */

export interface RedirectRow extends RedirectRule {
  note: string;
  updatedAt: string | null;
}

export const REDIRECT_BULK_MAX = 100;

const LIST_QUERY = `*[_type == "${REDIRECT_TYPE}" && !(_id in path("drafts.**"))] | order(_createdAt asc) {_id, from, to, permanent, enabled, note, _updatedAt, _rev}`;

interface RawRedirect {
  _id: string;
  _rev?: string;
  from?: unknown;
  to?: unknown;
  permanent?: unknown;
  enabled?: unknown;
  note?: unknown;
  _updatedAt?: unknown;
}

function toRow(raw: RawRedirect): RedirectRow {
  return {
    id: raw._id,
    from: typeof raw.from === 'string' ? raw.from : '',
    to: typeof raw.to === 'string' ? raw.to : '',
    permanent: raw.permanent !== false,
    enabled: raw.enabled !== false,
    note: typeof raw.note === 'string' ? raw.note : '',
    updatedAt: typeof raw._updatedAt === 'string' ? raw._updatedAt : null,
  };
}

export function redirectSiteHosts(): string[] {
  return siteHostsFor(getSiteUrl());
}

export function redirectLabel(r: { from: string; to: string }): string {
  return `${r.from || '—'} → ${r.to || '—'}`.slice(0, 200);
}

async function fetchAll(): Promise<RawRedirect[]> {
  const rows = await adminClient().fetch<RawRedirect[]>(LIST_QUERY);
  return Array.isArray(rows) ? rows : [];
}

export async function listRedirects(): Promise<RedirectRow[]> {
  return (await fetchAll()).map(toRow);
}

export async function getRedirect(id: string): Promise<RedirectRow | null> {
  const pid = assertDocId(id);
  const raw = await adminClient().fetch<RawRedirect | null>(
    `*[_id == $id && _type == "${REDIRECT_TYPE}"][0]{_id, from, to, permanent, enabled, note, _updatedAt}`,
    { id: pid },
  );
  return raw ? toRow(raw) : null;
}

export type SaveRedirectResult =
  | { ok: true; id: string; created: boolean }
  | { ok: false; error: string; fields?: RedirectFieldErrors };

const NOT_FOUND = 'Yönlendirme bulunamadı; silinmiş olabilir.';
const CONFLICT = 'Yönlendirme başka yerde değişti; sayfayı yenileyip tekrar deneyin.';

function isConflict(err: unknown): boolean {
  return (err as { statusCode?: number } | null)?.statusCode === 409;
}

/**
 * Creates (`id` null) or updates a redirect after full validation against every
 * other rule (unique source, no self-redirect, no chains or loops when enabled).
 */
export async function saveRedirect(actor: DocActor, id: string | null, input: unknown): Promise<SaveRedirectResult> {
  const pid = id === null ? null : assertDocId(id);
  const clean = sanitizeRedirectInput(input);
  if (typeof clean === 'string') return { ok: false, error: clean };

  const all = await fetchAll();
  const current = pid ? all.find((r) => r._id === pid) : undefined;
  if (pid && !current) return { ok: false, error: NOT_FOUND };

  const fields = checkRedirect({ id: pid, ...clean }, all.map(toRow), redirectSiteHosts());
  if (fields.from || fields.to || fields.note) {
    return { ok: false, error: fields.from ?? fields.to ?? fields.note ?? 'Geçersiz yönlendirme.', fields };
  }

  const values: Omit<RedirectInput, 'note'> & { note?: string } = {
    from: normalizeRedirectFrom(clean.from) as string,
    to: clean.to,
    permanent: clean.permanent,
    enabled: clean.enabled,
  };
  if (clean.note) values.note = clean.note;

  const client = adminClient();
  const tx = client.transaction();
  const docId = pid ?? randomUUID();
  if (current) {
    tx.patch(docId, (p) => {
      let next = p.ifRevisionId(current._rev as string).set(values);
      if (!clean.note) next = next.unset(['note']);
      return next;
    });
  } else {
    tx.create({ _id: docId, _type: REDIRECT_TYPE, ...values });
  }
  try {
    await tx.commit({ visibility: 'sync' });
  } catch (err) {
    if (isConflict(err)) return { ok: false, error: current ? CONFLICT : 'Bu kimlikte bir belge zaten var; tekrar deneyin.' };
    throw err;
  }

  logActivity(actor, {
    action: 'publish',
    targetId: docId,
    targetType: REDIRECT_TYPE,
    label: redirectLabel(values),
    detail: current ? 'Yönlendirme güncellendi.' : 'Yönlendirme eklendi.',
  });
  return { ok: true, id: docId, created: !current };
}

function bulkIds(ids: unknown): string[] {
  if (!Array.isArray(ids)) throw new Error('Geçersiz seçim.');
  if (ids.length > REDIRECT_BULK_MAX) throw new Error(`En fazla ${REDIRECT_BULK_MAX} öğe seçilebilir.`);
  const list = [...new Set(ids.map((id) => assertDocId(id)))];
  if (list.length === 0) throw new Error('Öğe seçilmedi.');
  return list;
}

/**
 * Turns rules on or off. Enabling re-runs the chain/loop check one rule at a
 * time (each enabled rule counts for the next), so a batch can never create a
 * loop; rules that fail stay as they were and are reported.
 */
export async function setRedirectsEnabled(actor: DocActor, ids: unknown, enabled: boolean): Promise<BulkResult> {
  const list = bulkIds(ids);
  const all = await fetchAll();
  const rows = all.map(toRow);
  const hosts = redirectSiteHosts();
  const done: string[] = [];
  const failed: BulkResult['failed'] = [];
  const changed: string[] = [];
  const tx = adminClient().transaction();

  for (const id of list) {
    const raw = all.find((r) => r._id === id);
    const row = rows.find((r) => r.id === id);
    if (!raw || !row) {
      failed.push({ id, label: id, error: NOT_FOUND });
      continue;
    }
    if (row.enabled === enabled) {
      done.push(id);
      continue;
    }
    if (enabled) {
      const errors = checkRedirect({ ...row, enabled: true }, rows, hosts);
      const error = errors.to ?? errors.from;
      if (error) {
        failed.push({ id, label: redirectLabel(row), error });
        continue;
      }
    }
    row.enabled = enabled;
    tx.patch(id, (p) => p.ifRevisionId(raw._rev as string).set({ enabled }));
    changed.push(id);
  }

  if (changed.length > 0) {
    try {
      await tx.commit({ visibility: 'sync' });
    } catch (err) {
      if (isConflict(err)) return { ok: false, done: [], failed: [{ id: '', label: 'Toplu işlem', error: CONFLICT }] };
      throw err;
    }
    done.push(...changed);
    const first = rows.find((r) => r.id === changed[0]);
    logActivity(actor, {
      action: enabled ? 'publish' : 'unpublish',
      targetId: changed.length === 1 ? changed[0] : undefined,
      targetType: REDIRECT_TYPE,
      label: changed.length === 1 && first ? redirectLabel(first) : `${changed.length} yönlendirme`,
      detail: enabled ? 'Yönlendirme etkinleştirildi.' : 'Yönlendirme devre dışı bırakıldı.',
    });
  }
  return { ok: failed.length === 0, done, failed };
}

/** Moves redirects to the trash one by one (trashDocument logs each). */
export async function trashRedirects(actor: DocActor, ids: unknown): Promise<BulkResult> {
  const list = bulkIds(ids);
  const rows = await listRedirects();
  const done: string[] = [];
  const failed: BulkResult['failed'] = [];
  for (const id of list) {
    const row = rows.find((r) => r.id === id);
    try {
      if (!row) throw new Error(NOT_FOUND);
      await trashDocument(id, REDIRECT_TYPE, actor);
      done.push(id);
    } catch (e) {
      failed.push({ id, label: row ? redirectLabel(row) : id, error: e instanceof Error ? e.message : 'Beklenmeyen hata.' });
    }
  }
  return { ok: failed.length === 0, done, failed };
}
