import 'server-only';

import { createHash, randomUUID } from 'node:crypto';

import type { ActivityAction } from './types';

import { logActivity } from './activity';
import { assertCan, type AdminUser } from './auth';
import { adminClient, hasWriteToken } from './client';
import { assertPrivateId } from './docs';
import {
  KVKK_MAX,
  makeSnippet,
  maskEmail,
  MESSAGE_EXPORT_MAX,
  MESSAGE_PAGE_SIZE,
  messagesToCsv,
  normalizeEmail,
  statusesOfTab,
  TRASH_RETENTION_DAYS,
  type MessageDetail,
  type MessageExportRow,
  type MessageRow,
  type MessageStatus,
  type MessageTab,
} from './messages.shared';

/**
 * Contact inbox. Every message is one private `admin.msg.<uuid>` document
 * (type adminMessage). The public /api/contact route stores them; the panel
 * reads and moves them. Text is only ever rendered escaped.
 */

const MAX_BULK = 100;
const STATUSES: readonly MessageStatus[] = ['unread', 'read', 'archived', 'trash'];

interface MessageDoc {
  _id: string;
  name?: string;
  email?: string;
  subject?: string;
  message?: string;
  lang?: 'tr' | 'en';
  status?: MessageStatus;
  receivedAt?: string;
  emailSent?: boolean;
  emailError?: string;
  trashedAt?: string;
}

function toRow(d: MessageDoc): MessageRow {
  return {
    id: d._id,
    name: d.name ?? '',
    email: d.email ?? '',
    subject: d.subject ?? '',
    snippet: makeSnippet(d.message ?? ''),
    status: d.status ?? 'read',
    receivedAt: d.receivedAt ?? '',
    emailSent: d.emailSent !== false,
  };
}

/* ── write side (public contact route) ───────────────────────────────────── */

export function hashIp(ip: string): string {
  return createHash('sha256')
    .update(`${ip}${process.env.ADMIN_SESSION_SECRET ?? ''}`)
    .digest('hex')
    .slice(0, 24);
}

/** Stored messages per rolling 24 h, overall and per sender IP (unauthenticated route: protects the dataset quota). */
export const MESSAGE_DAY_CAP = 200;
export const MESSAGE_IP_DAY_CAP = 20;

/**
 * Store a contact form submission. Returns the new id, or null without a
 * write token or past the daily caps (the notification e-mail still goes out
 * from the route; only the inbox copy is skipped).
 */
export async function storeContactMessage(
  input: { name: string; email: string; subject: string; message: string; lang?: string },
  meta: { ip: string; userAgent?: string | null },
): Promise<string | null> {
  if (!hasWriteToken()) return null;
  const client = adminClient();
  const ipHash = hashIp(meta.ip);
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const counts = await client.fetch<{ all?: number; ip?: number } | null>(
    `{"all": count(*[_type=="adminMessage" && receivedAt > $since]), "ip": count(*[_type=="adminMessage" && receivedAt > $since && ipHash==$ipHash])}`,
    { since, ipHash },
  );
  if ((counts?.all ?? 0) >= MESSAGE_DAY_CAP || (counts?.ip ?? 0) >= MESSAGE_IP_DAY_CAP) {
    console.warn('[admin/messages] daily cap reached; message not stored');
    return null;
  }
  const id = `admin.msg.${randomUUID()}`;
  await client.create({
    _id: id,
    _type: 'adminMessage',
    name: input.name,
    email: input.email,
    subject: input.subject,
    message: input.message,
    ...(input.lang === 'tr' || input.lang === 'en' ? { lang: input.lang } : {}),
    status: 'unread',
    receivedAt: new Date().toISOString(),
    ipHash,
    userAgent: (meta.userAgent ?? '').slice(0, 200),
    emailSent: false,
  });
  return id;
}

/** Record whether the notification e-mail went out. Failures are only logged by the caller. */
export async function markEmailResult(id: string, sent: boolean, error?: string): Promise<void> {
  const pid = assertPrivateId(id, 'admin.msg.');
  const patch = adminClient().patch(pid);
  if (sent) await patch.set({ emailSent: true }).unset(['emailError']).commit();
  else await patch.set({ emailSent: false, emailError: (error ?? 'E-posta gönderilemedi.').slice(0, 200) }).commit();
}

/* ── read side ───────────────────────────────────────────────────────────── */

const SEARCH_CLEAN = /[^\p{L}\p{N}@._\- ]+/gu;

/** GROQ filter + params shared by the list and the CSV export (same tab, same search). */
export function messageFilter(opts: { status?: MessageTab; q?: string }): { filter: string; statuses: MessageStatus[]; search: string } {
  const statuses = statusesOfTab(opts.status ?? 'inbox');
  const term = (opts.q ?? '').replace(SEARCH_CLEAN, ' ').trim().slice(0, 80);
  const search = term ? `${term.split(/\s+/).join('* ')}*` : '';
  const filter = `_type == "adminMessage" && _id in path("admin.**") && status in $statuses && ($search == "" || [name, email, subject] match $search)`;
  return { filter, statuses, search };
}

export async function listMessages(opts: {
  status?: MessageTab;
  q?: string;
  page?: number;
}): Promise<{ rows: MessageRow[]; total: number; page: number; pageCount: number }> {
  const { filter, statuses, search } = messageFilter(opts);
  const client = adminClient();
  const total = await client.fetch<number>(`count(*[${filter}])`, { statuses, search });
  const pageCount = Math.max(1, Math.ceil(total / MESSAGE_PAGE_SIZE));
  const page = Math.min(Math.max(1, Math.floor(opts.page ?? 1)), pageCount);
  const from = (page - 1) * MESSAGE_PAGE_SIZE;
  const docs = await client.fetch<MessageDoc[]>(
    `*[${filter}] | order(receivedAt desc)[$from...$to]{_id, name, email, subject, message, status, receivedAt, emailSent}`,
    { statuses, search, from, to: from + MESSAGE_PAGE_SIZE },
  );
  return { rows: docs.map(toRow), total, page, pageCount };
}

export async function getMessageCounts(): Promise<Record<MessageTab, number>> {
  const r = await adminClient().fetch<{ unread: number; read: number; archived: number; trash: number }>(
    `{
      "unread": count(*[_type == "adminMessage" && status == "unread"]),
      "read": count(*[_type == "adminMessage" && status == "read"]),
      "archived": count(*[_type == "adminMessage" && status == "archived"]),
      "trash": count(*[_type == "adminMessage" && status == "trash"])
    }`,
  );
  return { inbox: r.unread + r.read, unread: r.unread, archived: r.archived, trash: r.trash };
}

/** One message in full, or null when it does not exist. Throws for a malformed id. */
export async function getMessage(id: string): Promise<MessageDetail | null> {
  const pid = assertPrivateId(id, 'admin.msg.');
  const d = await adminClient().fetch<MessageDoc | null>(`*[_id == $id && _type == "adminMessage"][0]`, { id: pid });
  if (!d) return null;
  return {
    ...toRow(d),
    snippet: '',
    message: d.message ?? '',
    ...(d.lang ? { lang: d.lang } : {}),
    ...(d.emailError ? { emailError: d.emailError } : {}),
    ...(d.trashedAt ? { trashedAt: d.trashedAt } : {}),
  };
}

export async function countUnreadMessages(): Promise<number> {
  try {
    return await adminClient().fetch<number>(`count(*[_type == "adminMessage" && status == "unread"])`);
  } catch {
    return 0;
  }
}

/* ── moves ───────────────────────────────────────────────────────────────── */

function cleanIds(ids: unknown): string[] {
  if (!Array.isArray(ids) || ids.length === 0) throw new Error('Mesaj seçilmedi.');
  if (ids.length > MAX_BULK) throw new Error(`Tek seferde en fazla ${MAX_BULK} mesaj işlenebilir.`);
  return [...new Set(ids.map((id) => assertPrivateId(id, 'admin.msg.')))];
}

/** Move messages to a status. Moving to trash stamps `trashedAt`; moving out clears it. */
export async function setStatus(ids: string[], status: MessageStatus, actor: AdminUser): Promise<number> {
  assertCan(actor, 'messages.manage');
  if (!STATUSES.includes(status)) throw new Error('Geçersiz durum.');
  const list = cleanIds(ids);
  const tx = adminClient().transaction();
  const now = new Date().toISOString();
  for (const id of list) {
    tx.patch(id, (p) => (status === 'trash' ? p.set({ status, trashedAt: now }) : p.set({ status }).unset(['trashedAt'])));
  }
  await tx.commit();
  return list.length;
}

/** Mark one message read, only when it is still unread (opening a message never un-archives it). */
export async function markRead(id: string, actor: AdminUser): Promise<boolean> {
  assertCan(actor, 'messages.manage');
  const pid = assertPrivateId(id, 'admin.msg.');
  const client = adminClient();
  const current = await client.fetch<string | null>(`*[_id == $id && _type == "adminMessage"][0].status`, { id: pid });
  if (current !== 'unread') return false;
  await client.patch(pid).set({ status: 'read' }).commit();
  return true;
}

/** Permanently delete messages that are already in the trash. */
export async function deleteMessages(ids: string[], actor: AdminUser): Promise<{ deleted: number; skipped: number }> {
  assertCan(actor, 'messages.delete');
  const list = cleanIds(ids);
  const client = adminClient();
  const inTrash = await client.fetch<string[]>(`*[_id in $ids && _type == "adminMessage" && status == "trash"]._id`, { ids: list });
  if (inTrash.length > 0) {
    const tx = client.transaction();
    for (const id of inTrash) tx.delete(id);
    await tx.commit();
    logActivity(actor, {
      action: 'message_delete',
      targetType: 'adminMessage',
      label: `${inTrash.length} mesaj`,
      detail: 'Çöpten kalıcı olarak silindi',
    });
  }
  return { deleted: inTrash.length, skipped: list.length - inTrash.length };
}

/** Housekeeping: remove messages that sat in the trash for 30 days. */
export async function purgeTrashedMessages(now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - TRASH_RETENTION_DAYS * 86_400_000).toISOString();
  const client = adminClient();
  const ids = await client.fetch<string[]>(
    `*[_type == "adminMessage" && status == "trash" && defined(trashedAt) && trashedAt < $cutoff][0...100]._id`,
    { cutoff },
  );
  if (!ids.length) return 0;
  const tx = client.transaction();
  for (const id of ids) tx.delete(id);
  await tx.commit();
  return ids.length;
}

/* ── exports and KVKK requests ───────────────────────────────────────────── */

const EXPORT_ACTION: ActivityAction = 'message_export';

const EXPORT_PROJECTION = '{_id, name, email, subject, message, lang, status, receivedAt}';

function toExportRow(d: MessageDoc): MessageExportRow {
  return {
    id: d._id,
    name: d.name ?? '',
    email: d.email ?? '',
    subject: d.subject ?? '',
    message: d.message ?? '',
    status: d.status ?? 'read',
    receivedAt: d.receivedAt ?? '',
    ...(d.lang ? { lang: d.lang } : {}),
  };
}

/** CSV of every message in the given tab + search (newest first, at most MESSAGE_EXPORT_MAX). */
export async function exportMessagesCsv(
  opts: { status?: MessageTab; q?: string },
  actor: AdminUser,
): Promise<{ csv: string; count: number; truncated: boolean }> {
  assertCan(actor, 'messages.export');
  const { filter, statuses, search } = messageFilter(opts);
  const docs = await adminClient().fetch<MessageDoc[]>(
    `*[${filter}] | order(receivedAt desc)[0...$max]${EXPORT_PROJECTION}`,
    { statuses, search, max: MESSAGE_EXPORT_MAX + 1 },
  );
  const truncated = docs.length > MESSAGE_EXPORT_MAX;
  const rows = docs.slice(0, MESSAGE_EXPORT_MAX).map(toExportRow);
  logActivity(actor, {
    action: EXPORT_ACTION,
    targetType: 'adminMessage',
    label: `${rows.length} mesaj`,
    // The search term may be a sender's e-mail or name: log only that a search was used.
    detail: `CSV dışa aktarma (${opts.status ?? 'inbox'}${opts.q?.trim() ? ', aramalı' : ''})`,
  });
  return { csv: messagesToCsv(rows), count: rows.length, truncated };
}

function kvkkEmail(raw: unknown): string {
  const email = normalizeEmail(raw);
  if (!email) throw new Error('Geçerli bir e-posta adresi girin.');
  return email;
}

const BY_EMAIL = `_type == "adminMessage" && _id in path("admin.msg.**") && lower(email) == $email`;

/** Every stored message from one address (all tabs, trash included), newest first. */
export async function findMessagesByEmail(rawEmail: unknown, actor: AdminUser): Promise<MessageRow[]> {
  assertCan(actor, 'messages.export');
  const email = kvkkEmail(rawEmail);
  const docs = await adminClient().fetch<MessageDoc[]>(
    `*[${BY_EMAIL}] | order(receivedAt desc)[0...$max]{_id, name, email, subject, message, status, receivedAt, emailSent}`,
    { email, max: KVKK_MAX },
  );
  return docs.map(toRow);
}

/** KVKK access request: everything stored for one address, as pretty JSON. Logged with a masked address. */
export async function exportMessagesByEmail(rawEmail: unknown, actor: AdminUser): Promise<{ json: string; count: number }> {
  assertCan(actor, 'messages.export');
  const email = kvkkEmail(rawEmail);
  const docs = await adminClient().fetch<(MessageDoc & { userAgent?: string })[]>(
    `*[${BY_EMAIL}] | order(receivedAt desc)[0...$max]{_id, name, email, subject, message, lang, status, receivedAt, userAgent}`,
    // An access request must hold everything stored, not just the first KVKK_MAX the tool lists.
    { email, max: MESSAGE_EXPORT_MAX },
  );
  const payload = {
    email,
    exportedAt: new Date().toISOString(),
    count: docs.length,
    note: 'İletişim formu üzerinden gönderilen ve F28 panelinde saklanan mesajlar. IP adresleri saklanmaz (yalnızca tek yönlü özet).',
    messages: docs.map((d) => ({ ...toExportRow(d), ...(d.userAgent ? { userAgent: d.userAgent } : {}) })),
  };
  logActivity(actor, {
    action: EXPORT_ACTION,
    targetType: 'adminMessage',
    label: maskEmail(email),
    detail: `KVKK erişim talebi: ${docs.length} mesaj JSON olarak dışa aktarıldı`,
  });
  return { json: JSON.stringify(payload, null, 2), count: docs.length };
}

/**
 * KVKK deletion request: permanently deletes every message from one address,
 * whatever its tab. `expected` is the count the editor confirmed (the list
 * the tool showed); when it no longer matches (a new message arrived
 * meanwhile) nothing is deleted. Above KVKK_MAX messages one call deletes the
 * KVKK_MAX newest — the same rows the tool listed — and the tool lists the
 * rest for another round.
 */
export async function deleteMessagesByEmail(rawEmail: unknown, expected: unknown, actor: AdminUser): Promise<number> {
  assertCan(actor, 'messages.delete');
  const email = kvkkEmail(rawEmail);
  const client = adminClient();
  const found = await client.fetch<string[]>(`*[${BY_EMAIL}] | order(receivedAt desc)[0...$max]._id`, {
    email,
    max: KVKK_MAX + 1,
  });
  if (found.length === 0) throw new Error('Bu adrese ait mesaj bulunamadı.');
  const ids = found.slice(0, KVKK_MAX);
  if (ids.length !== expected) throw new Error(`Mesaj sayısı değişti (şimdi ${ids.length}). Listeyi yenileyip tekrar onaylayın.`);
  const tx = client.transaction();
  for (const id of ids) tx.delete(assertPrivateId(id, 'admin.msg.'));
  await tx.commit();
  logActivity(actor, {
    action: 'message_delete',
    targetType: 'adminMessage',
    label: maskEmail(email),
    detail: `KVKK silme talebi: ${ids.length} mesaj kalıcı olarak silindi`,
  });
  return ids.length;
}
