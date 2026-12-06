/**
 * Shareable client preview links — pure, client-safe helpers and types.
 *
 * A link is a private document `admin.share.<uuid>` that names ONE content
 * document. The URL `/preview/<token>` carries a random 32-byte token; only
 * its SHA-256 hash is stored. The public route resolves the hash, checks
 * expiry and revocation and renders that single document's draft — it never
 * turns on site-wide draft mode.
 */

/** Document types the preview route can render. */
export const SHARE_TYPES = ['aiWork', 'productionProject', 'photographer'] as const;
export type ShareDocType = (typeof SHARE_TYPES)[number];

export function isShareType(value: unknown): value is ShareDocType {
  return typeof value === 'string' && (SHARE_TYPES as readonly string[]).includes(value);
}

export const SHARE_ID_PREFIX = 'admin.share.';
export const SHARE_DOC_TYPE = 'adminShare';
export const SHARE_DEFAULT_DAYS = 7;
export const SHARE_EXPIRY_OPTIONS = [1, 3, 7, 14, 30] as const;
export const SHARE_MAX_DAYS = 30;
/** Active (not expired, not revoked) links per document. */
export const SHARE_ACTIVE_MAX = 10;
/** Expired or revoked links are purged this long after they stopped working. */
export const SHARE_PURGE_AFTER_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

/** base64url of 32 random bytes: exactly 43 characters. */
export const SHARE_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const SHARE_ID_RE = /^admin\.share\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function isShareToken(value: unknown): value is string {
  return typeof value === 'string' && SHARE_TOKEN_RE.test(value);
}

export function isShareId(value: unknown): value is string {
  return typeof value === 'string' && SHARE_ID_RE.test(value);
}

/** Path of the public preview for `token`. */
export function sharePath(token: string): string {
  return `/preview/${token}`;
}

/** Whole days between 1 and SHARE_MAX_DAYS; anything else becomes the default. */
export function clampShareDays(value: unknown): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  if (!Number.isFinite(n)) return SHARE_DEFAULT_DAYS;
  return Math.min(SHARE_MAX_DAYS, Math.max(1, Math.round(n)));
}

export function shareExpiry(now: Date, days: number): string {
  return new Date(now.getTime() + clampShareDays(days) * DAY_MS).toISOString();
}

export type ShareStatus = 'active' | 'expired' | 'revoked';

export const SHARE_STATUS_LABELS: Record<ShareStatus, string> = {
  active: 'Etkin',
  expired: 'Süresi doldu',
  revoked: 'İptal edildi',
};

export function shareStatus(link: { expiresAt?: unknown; revoked?: unknown }, now: number = Date.now()): ShareStatus {
  if (link.revoked === true) return 'revoked';
  const exp = typeof link.expiresAt === 'string' ? Date.parse(link.expiresAt) : NaN;
  if (!Number.isFinite(exp) || exp <= now) return 'expired';
  return 'active';
}

/** A link as the panel lists it — never the token or its hash. */
export interface ShareLinkPublic {
  id: string;
  docId: string;
  docType: ShareDocType;
  createdBy: { id: string; name: string };
  createdAt: string;
  expiresAt: string;
  revokedAt?: string;
  revokedBy?: { id: string; name: string };
  status: ShareStatus;
}

/** Stored document shape (`admin.share.<uuid>`). */
export interface ShareDoc {
  _id: string;
  _type: typeof SHARE_DOC_TYPE;
  docId: string;
  docType: ShareDocType;
  tokenHash: string;
  createdBy: { id: string; name: string };
  createdAt: string;
  expiresAt: string;
  revoked: boolean;
  revokedAt?: string;
  revokedBy?: { id: string; name: string };
}

export function toPublicShare(doc: ShareDoc, now: number = Date.now()): ShareLinkPublic {
  return {
    id: doc._id,
    docId: doc.docId,
    docType: doc.docType,
    createdBy: doc.createdBy ?? { id: '', name: '' },
    createdAt: doc.createdAt,
    expiresAt: doc.expiresAt,
    ...(doc.revokedAt ? { revokedAt: doc.revokedAt } : {}),
    ...(doc.revokedBy ? { revokedBy: doc.revokedBy } : {}),
    status: shareStatus(doc, now),
  };
}

/** True when the link stopped working (expired or revoked) more than SHARE_PURGE_AFTER_DAYS ago. */
export function isSharePurgeable(link: { expiresAt?: unknown; revoked?: unknown; revokedAt?: unknown }, now: number): boolean {
  const cutoff = now - SHARE_PURGE_AFTER_DAYS * DAY_MS;
  const exp = typeof link.expiresAt === 'string' ? Date.parse(link.expiresAt) : NaN;
  if (!Number.isFinite(exp) || exp <= cutoff) return true;
  if (link.revoked === true) {
    const rev = typeof link.revokedAt === 'string' ? Date.parse(link.revokedAt) : NaN;
    return !Number.isFinite(rev) || rev <= cutoff;
  }
  return false;
}
