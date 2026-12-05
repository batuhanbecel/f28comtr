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
