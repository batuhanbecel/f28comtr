/**
 * File transfers (transfer.f28.com.tr): pure helpers and types shared by the
 * proxy, the server and the browser. No I/O, no Next.js imports.
 *
 * A transfer is a private document `admin.transfer.<uuid>`; its files live in
 * one Google Drive folder. Browsers upload straight to Drive, so file bytes
 * never pass through Vercel (4.5 MB body limit).
 */

export const TRANSFER_DOC_TYPE = 'adminTransfer';
export const TRANSFER_ID_PREFIX = 'admin.transfer.';
/** Request header proxy.ts sets for the root layout: transfer pages carry no site chrome. */
export const TRANSFER_SURFACE_HEADER = 'x-f28-transfer';
export const DEFAULT_TRANSFER_ORIGIN = 'https://transfer.f28.com.tr';

/** 0 = kept until somebody deletes it. */
export const TRANSFER_EXPIRY_OPTIONS = [3, 7, 14, 30, 0] as const;
/** `expiresAt` of a transfer without a last day: a real date, so every comparison keeps working. */
export const TRANSFER_FOREVER = '9999-12-31T00:00:00.000Z';
/** Google empties its trash after 30 days; an expired transfer can be reopened until then. */
export const TRANSFER_RECOVER_DAYS = 28;
export const TRANSFER_DEFAULT_DAYS = 7;
export const TRANSFER_MAX_FILES = 300;
/** Drive refuses a file above 750 GB and blocks the account for 24 hours; stay well below. */
export const TRANSFER_MAX_BYTES = 200 * 1024 ** 3;
export const TRANSFER_TITLE_MAX = 120;
export const TRANSFER_MESSAGE_MAX = 2000;
export const TRANSFER_NAME_MAX = 240;
export const TRANSFER_MAX_RECIPIENTS = 10;
export const TRANSFER_PASSWORD_MIN = 6;
export const TRANSFER_PASSWORD_MAX = 128;
/** Uploads that never finished are removed after this many days. */
export const TRANSFER_ABANDONED_DAYS = 3;

const DAY_MS = 86_400_000;
const EMAIL_RE = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/;
/**
 * Ten letters and digits, always with a digit: that keeps a link apart from the site's own
 * ten-letter paths (/production, /portfolios). Links sent before had 43 characters and still work.
 */
const TOKEN_RE = /^(?:(?=[A-Za-z]*\d)[A-Za-z0-9]{10}|[A-Za-z0-9_-]{43})$/;
const ID_RE = /^admin\.transfer\.[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const KEY_RE = /^f\d{1,3}$/;

export const isTransferToken = (v: unknown): v is string => typeof v === 'string' && TOKEN_RE.test(v);
export const isTransferId = (v: unknown): v is string => typeof v === 'string' && ID_RE.test(v);
export const isFileKey = (v: unknown): v is string => typeof v === 'string' && KEY_RE.test(v);

export interface TransferFile {
  _key: string;
  name: string;
  size: number;
  mime: string;
  /** Set once the upload is verified in Drive. */
  driveId?: string;
}

/** A transfer as its sender lists it. */
export interface TransferSummary {
  id: string;
  title: string;
  link: string | null;
  message: string;
  recipients: string[];
  files: Pick<TransferFile, '_key' | 'name' | 'size' | 'mime'>[];
  totalSize: number;
  downloads: number;
  previews: number;
  /** Past its last day: the link is closed, but the files can still be brought back. */
  expired: boolean;
  hasPassword: boolean;
  createdAt: string;
  expiresAt: string;
  createdBy: string;
}

export interface TransferInput {
  title: string;
  message: string;
  days: number;
  password: string;
  recipients: string[];
  files: { name: string; size: number; mime: string }[];
}

/** Drops control and bidi-override characters (which can disguise an extension) and trims. */
function cleanText(value: unknown, max: number, keepNewlines = false): string {
  if (typeof value !== 'string') return '';
  const text = value.replace(/[\u202a-\u202e\u2066-\u2069]/g, '');
  const safe = keepNewlines ? text.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '') : text.replace(/[\u0000-\u001f\u007f]/g, '');
  return safe.trim().slice(0, max);
}

/** Shortens a long name but keeps its extension. */
export function cleanFileName(value: unknown): string {
  const name = cleanText(value, 4000);
  if (name.length <= TRANSFER_NAME_MAX) return name;
  const ext = /\.[A-Za-z0-9]{1,10}$/.exec(name)?.[0] ?? '';
  return name.slice(0, TRANSFER_NAME_MAX - ext.length) + ext;
}

export function parseRecipients(value: string): string[] {
  return [...new Set(value.split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean))];
}

/** Whitelists client input. Returns a Turkish error for anything unacceptable. */
export function sanitizeTransferInput(raw: unknown): TransferInput | string {
  if (!raw || typeof raw !== 'object') return 'Geçersiz form.';
  const o = raw as Record<string, unknown>;

  if (!Array.isArray(o.files) || o.files.length === 0) return 'En az bir dosya ekleyin.';
  if (o.files.length > TRANSFER_MAX_FILES) return `Bir transferde en fazla ${TRANSFER_MAX_FILES} dosya olabilir. Dosyaları zipleyin.`;
  const files: TransferInput['files'] = [];
  for (const item of o.files as Record<string, unknown>[]) {
    const name = cleanFileName(item?.name);
    const size = item?.size;
    if (!name) return 'Adı okunamayan bir dosya var.';
    if (typeof size !== 'number' || !Number.isSafeInteger(size) || size <= 0) return `“${name}” boş ya da okunamıyor.`;
    const mime = typeof item.mime === 'string' && /^[\w.+-]+\/[\w.+-]+$/.test(item.mime) ? item.mime : 'application/octet-stream';
    files.push({ name, size, mime });
  }
  if (files.reduce((n, f) => n + f.size, 0) > TRANSFER_MAX_BYTES) {
    return `Bir transfer en fazla ${formatBytes(TRANSFER_MAX_BYTES)} olabilir.`;
  }

  const days = (TRANSFER_EXPIRY_OPTIONS as readonly unknown[]).includes(o.days) ? (o.days as number) : TRANSFER_DEFAULT_DAYS;
  const password = typeof o.password === 'string' ? o.password : '';
  if (password && (password.length < TRANSFER_PASSWORD_MIN || password.length > TRANSFER_PASSWORD_MAX)) {
    return `Şifre ${TRANSFER_PASSWORD_MIN} ile ${TRANSFER_PASSWORD_MAX} karakter arasında olmalı.`;
  }
  const recipients = Array.isArray(o.recipients) ? parseRecipients(o.recipients.filter((r) => typeof r === 'string').join(',')) : [];
  if (recipients.length > TRANSFER_MAX_RECIPIENTS) return `En fazla ${TRANSFER_MAX_RECIPIENTS} alıcı ekleyebilirsiniz.`;
  const bad = recipients.find((r) => r.length > 254 || !EMAIL_RE.test(r));
  if (bad) return `Geçersiz e-posta adresi: ${bad.slice(0, 80)}`;

  return {
    title: cleanText(o.title, TRANSFER_TITLE_MAX) || files[0].name,
    message: cleanText(o.message, TRANSFER_MESSAGE_MAX, true),
    days,
    password,
    recipients,
    files,
  };
}

export function transferExpiry(now: Date, days: number): string {
  return days === 0 ? TRANSFER_FOREVER : new Date(now.getTime() + days * DAY_MS).toISOString();
}

export const isForever = (expiresAt: string) => expiresAt === TRANSFER_FOREVER;

export const expiryOptionLabel = (days: number) => (days === 0 ? 'Süresiz' : `${days} gün`);

export interface TransferChange {
  title?: string;
  days?: number;
  /** Empty string removes the password. */
  password?: string;
}

/** Whitelists an edit of a sent transfer. Returns a Turkish error for anything unacceptable. */
export function sanitizeTransferChange(raw: unknown): TransferChange | string {
  if (!raw || typeof raw !== 'object') return 'Geçersiz form.';
  const o = raw as Record<string, unknown>;
  const out: TransferChange = {};
  if (o.title !== undefined) {
    out.title = cleanText(o.title, TRANSFER_TITLE_MAX);
    if (!out.title) return 'Başlık boş olamaz.';
  }
  if (o.days !== undefined) {
    if (!(TRANSFER_EXPIRY_OPTIONS as readonly unknown[]).includes(o.days)) return 'Geçersiz süre.';
    out.days = o.days as number;
  }
  if (o.password !== undefined) {
    if (typeof o.password !== 'string') return 'Geçersiz şifre.';
    if (o.password && (o.password.length < TRANSFER_PASSWORD_MIN || o.password.length > TRANSFER_PASSWORD_MAX)) {
      return `Şifre ${TRANSFER_PASSWORD_MIN} ile ${TRANSFER_PASSWORD_MAX} karakter arasında olmalı.`;
    }
    out.password = o.password;
  }
  return Object.keys(out).length > 0 ? out : 'Değişiklik yok.';
}

/** Decimal comma in Turkish, point in English: "1,4 GB" / "1.4 GB". */
export function formatBytes(bytes: number, lang: 'tr' | 'en' = 'tr'): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let n = Math.max(0, bytes);
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i += 1;
  }
  const digits = i === 0 || n >= 100 ? 0 : 1;
  return `${new Intl.NumberFormat(lang === 'tr' ? 'tr-TR' : 'en-GB', { maximumFractionDigits: digits }).format(n)} ${units[i]}`;
}

/** Public origin of the transfer page (NEXT_PUBLIC_TRANSFER_URL overrides it). */
export function transferOrigin(): string {
  const raw = process.env.NEXT_PUBLIC_TRANSFER_URL?.trim().replace(/\/+$/, '');
  return raw || DEFAULT_TRANSFER_ORIGIN;
}

/** The link a client gets. Local development has no subdomain, so it uses the plain path. */
export function transferLink(token: string, requestOrigin: string | null): string {
  if (requestOrigin && /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(requestOrigin)) {
    return `${requestOrigin}/transfer/${token}`;
  }
  return `${transferOrigin()}/${token}`;
}

export type TransferRoute = { kind: 'none' } | { kind: 'page'; path: string } | { kind: 'away' };

/**
 * What the proxy does with a non-admin request. On the transfer host "/" is
 * the send page and "/<token>" a transfer; every other page belongs to the
 * main site. On other hosts only /transfer itself is a transfer page.
 */
/** Largest piece of a file one zip request may ask for. */
export const ZIP_PART_SIZE = 32 * 1024 ** 2;

/** A zip request's `Range: bytes=a-b`, cut to the file and the largest part; null when it is not usable. */
export function zipPartRange(header: string | null, size: number): { from: number; to: number } | null {
  const m = /^bytes=(\d{1,15})-(\d{1,15})$/.exec(header ?? '');
  if (!m) return null;
  const from = Number(m[1]);
  const to = Math.min(Number(m[2]), size - 1, from + ZIP_PART_SIZE - 1);
  return from <= to ? { from, to } : null;
}

export function transferRoute(host: string | null, pathname: string): TransferRoute {
  if (pathname === '/transfer' || pathname.startsWith('/transfer/')) return { kind: 'page', path: pathname };
  if (!host || host.toLowerCase() !== new URL(transferOrigin()).host) return { kind: 'none' };
  if (pathname === '/') return { kind: 'page', path: '/transfer' };
  const token = pathname.slice(1).replace(/\/$/, '');
  if (isTransferToken(token)) return { kind: 'page', path: `/transfer/${token}` };
  if (pathname.startsWith('/api/') || pathname.startsWith('/_next/') || pathname.startsWith('/_vercel/')) return { kind: 'none' };
  return { kind: 'away' };
}
