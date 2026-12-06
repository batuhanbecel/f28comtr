/** Client-safe pieces of the contact inbox. */

export type MessageStatus = 'unread' | 'read' | 'archived' | 'trash';

export type MessageTab = 'inbox' | 'unread' | 'archived' | 'trash';

export const MESSAGE_TABS: { value: MessageTab; label: string; statuses: MessageStatus[] }[] = [
  { value: 'inbox', label: 'Gelen kutusu', statuses: ['unread', 'read'] },
  { value: 'unread', label: 'Okunmamış', statuses: ['unread'] },
  { value: 'archived', label: 'Arşiv', statuses: ['archived'] },
  { value: 'trash', label: 'Çöp', statuses: ['trash'] },
];

export const MESSAGE_PAGE_SIZE = 50;
export const SNIPPET_LENGTH = 120;
export const TRASH_RETENTION_DAYS = 30;

export function isMessageTab(v: unknown): v is MessageTab {
  return MESSAGE_TABS.some((t) => t.value === v);
}

export function statusesOfTab(tab: MessageTab): MessageStatus[] {
  return MESSAGE_TABS.find((t) => t.value === tab)?.statuses ?? ['unread', 'read'];
}

export interface MessageRow {
  id: string;
  name: string;
  email: string;
  subject: string;
  snippet: string;
  status: MessageStatus;
  receivedAt: string;
  emailSent: boolean;
}

export interface MessageDetail extends MessageRow {
  message: string;
  lang?: 'tr' | 'en';
  emailError?: string;
  trashedAt?: string;
}

export const LANG_LABELS: Record<string, string> = { tr: 'Türkçe', en: 'English' };

export const PRIVACY_NOTE =
  'Mesajlar kişisel veri içerir; yalnızca yetkili ekip görür. Çöpteki mesajlar 30 gün sonra silinir.';

/** First `max` characters on one line, with an ellipsis when cut. */
export function makeSnippet(text: string, max = SNIPPET_LENGTH): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

/** `mailto:` link that replies to a message ('Re: ' subject, everything URL-encoded). */
export function replyHref(email: string, subject: string): string {
  const to = encodeURIComponent(email).replace(/%40/g, '@');
  const subj = /^re:/i.test(subject.trim()) ? subject.trim() : `Re: ${subject.trim()}`;
  return `mailto:${to}?subject=${encodeURIComponent(subj.replace(/[\r\n]+/g, ' '))}`;
}

/* ── exports (CSV of the current filter, KVKK JSON) ──────────────────────── */

export const STATUS_LABELS: Record<MessageStatus, string> = {
  unread: 'Okunmamış',
  read: 'Okundu',
  archived: 'Arşiv',
  trash: 'Çöp',
};

/** Most messages one CSV export holds (the inbox is capped at 200 stored messages a day). */
export const MESSAGE_EXPORT_MAX = 5000;
/** Most messages the KVKK tool lists or deletes for one address in one go (the JSON export holds up to MESSAGE_EXPORT_MAX). */
export const KVKK_MAX = 500;

/** Row of a CSV / KVKK export (full text, no internal fields). */
export interface MessageExportRow {
  id: string;
  name: string;
  email: string;
  subject: string;
  message: string;
  status: MessageStatus;
  receivedAt: string;
  lang?: 'tr' | 'en';
}

/**
 * One CSV cell, always quoted (RFC 4180: inner quotes doubled). Cells that a
 * spreadsheet would run as a formula (= + - @, or a leading tab/CR) get a
 * leading apostrophe first, so an exported message can never execute.
 */
export function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

/** Semicolon separator: Excel with a Turkish locale opens it in columns; Sheets detects it. */
export const CSV_SEPARATOR = ';';

const CSV_HEADER = ['Tarih', 'Ad', 'E-posta', 'Konu', 'Mesaj', 'Durum', 'Dil'];

/** CSV text with a UTF-8 BOM (Excel needs it for Turkish characters) and CRLF line ends. */
export function messagesToCsv(rows: MessageExportRow[]): string {
  const lines = [CSV_HEADER, ...rows.map((r) => [r.receivedAt, r.name, r.email, r.subject, r.message, STATUS_LABELS[r.status] ?? r.status, r.lang ?? ''])];
  return `﻿${lines.map((cells) => cells.map(csvCell).join(CSV_SEPARATOR)).join('\r\n')}\r\n`;
}

/** File name for an export, stamped with the Istanbul date: mesajlar-2026-12-05.csv. */
export function exportFileName(prefix: string, ext: 'csv' | 'json', now: Date = new Date()): string {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  return `${prefix}-${day}.${ext}`;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Trimmed, lower-cased address, or null when it is not an e-mail address. */
export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const e = raw.trim().toLowerCase();
  return e.length <= 254 && EMAIL_RE.test(e) ? e : null;
}

/** 'a***@example.com' — the activity log keeps no full address after a KVKK deletion. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at < 1) return '***';
  return `${email[0]}***${email.slice(at)}`;
}

export const KVKK_NOTE =
  'KVKK kapsamındaki erişim ve silme talepleri için: bir e-posta adresine ait tüm mesajları bulun, JSON olarak dışa aktarın veya kalıcı olarak silin. Silme geri alınamaz; etkinlik kaydında adres maskelenir.';
