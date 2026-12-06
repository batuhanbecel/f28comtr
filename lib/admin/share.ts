import 'server-only';

import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';

import { logActivity } from './activity';
import type { AdminUser } from './auth';
import { adminClient } from './client';
import { assertDocId, docLabel, isContentDocId, toDraftId } from './docs';
import { can } from './permissions';
import {
  isShareId,
  isSharePurgeable,
  isShareToken,
  isShareType,
  sharePath,
  shareExpiry,
  SHARE_ACTIVE_MAX,
  SHARE_DOC_TYPE,
  SHARE_ID_PREFIX,
  toPublicShare,
  type ShareDoc,
  type ShareDocType,
  type ShareLinkPublic,
} from './share.shared';
import type { ActivityAction } from './types';

/**
 * Shareable client preview links (round 2, item 2). Private documents
 * `admin.share.<uuid>`; the URL token is shown once at creation and only its
 * SHA-256 hash is stored, so a dataset export never reveals a working link.
 * See lib/admin/share.shared.ts and app/preview/[token].
 */

type Actor = Pick<AdminUser, 'id' | 'name' | 'role'>;

const SHARE_CREATE: ActivityAction = 'share_create';
const SHARE_REVOKE: ActivityAction = 'share_revoke';

const FORBIDDEN = 'Bu işlem için yetkiniz yok.';

/** Random 32-byte URL token (base64url, 43 characters). */
export function newShareToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Lowercase hex SHA-256 of the token — what the share document stores. */
export function hashShareToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a, 'utf8');
  const y = Buffer.from(b, 'utf8');
  return x.length === y.length && timingSafeEqual(x, y);
}

function assertActor(actor: Actor | null | undefined): asserts actor is Actor {
  if (!actor || !can(actor.role, 'preview.share')) throw new Error(FORBIDDEN);
}

function assertShareId(id: unknown): string {
  if (!isShareId(id)) throw new Error('Geçersiz bağlantı kimliği');
  return id;
}

interface DocHead {
  _id: string;
  _type: string;
  [key: string]: unknown;
}

/** The document (draft over published) the link will show; throws when it is missing or of another type. */
async function loadTarget(id: string, type: ShareDocType): Promise<DocHead> {
  const { published, draft } = await adminClient().fetch<{ published: DocHead | null; draft: DocHead | null }>(
    `{"published": *[_id == $id][0]{_id, _type, brand, title, fullName, name}, "draft": *[_id == $draftId][0]{_id, _type, brand, title, fullName, name}}`,
    { id, draftId: toDraftId(id) },
  );
  const doc = draft ?? published;
  if (!doc) throw new Error('Belge bulunamadı');
  if ((published && published._type !== type) || (draft && draft._type !== type)) throw new Error('Belge türü uyuşmuyor');
  return doc;
}

export interface CreatedShareLink {
  link: ShareLinkPublic;
  /** Shown once; never stored. */
  token: string;
  path: string;
}

/** New preview link for one document (default 7 days, at most SHARE_ACTIVE_MAX active per document). */
export async function createShareLink(
  ref: { id: string; type: string },
  days: number,
  actor: Actor,
  now: Date = new Date(),
): Promise<CreatedShareLink> {
  assertActor(actor);
  const id = assertDocId(ref?.id);
  if (!isShareType(ref?.type)) throw new Error('Bu içerik türü için önizleme bağlantısı oluşturulamaz.');
  const type = ref.type;
  const target = await loadTarget(id, type);

  const client = adminClient();
  const active = await client.fetch<number>(
    `count(*[_type == $shareType && docId == $docId && revoked != true && expiresAt > $now])`,
    { shareType: SHARE_DOC_TYPE, docId: id, now: now.toISOString() },
  );
  if (typeof active === 'number' && active >= SHARE_ACTIVE_MAX) {
    throw new Error(`Bu içerik için en fazla ${SHARE_ACTIVE_MAX} etkin bağlantı olabilir. Önce eskilerden birini iptal edin.`);
  }

  const token = newShareToken();
  const doc: ShareDoc = {
    _id: `${SHARE_ID_PREFIX}${randomUUID()}`,
    _type: SHARE_DOC_TYPE,
    docId: id,
    docType: type,
    tokenHash: hashShareToken(token),
    createdBy: { id: actor.id, name: actor.name },
    createdAt: now.toISOString(),
    expiresAt: shareExpiry(now, days),
    revoked: false,
  };
  await client.create(doc);

  logActivity(actor, {
    action: SHARE_CREATE,
    targetId: id,
    targetType: type,
    label: docLabel(target, type),
    detail: `Önizleme bağlantısı, son geçerlilik ${doc.expiresAt.slice(0, 10)}`,
  });
  return { link: toPublicShare(doc, now.getTime()), token, path: sharePath(token) };
}

/** Links of one document, newest first (never the hash). */
export async function listShareLinks(docId: string, now: Date = new Date()): Promise<ShareLinkPublic[]> {
  const id = assertDocId(docId);
  const rows = await adminClient().fetch<ShareDoc[] | null>(
    `*[_type == $shareType && docId == $docId && _id in path("admin.share.*")] | order(createdAt desc)[0...50]{
      _id, _type, docId, docType, createdBy, createdAt, expiresAt, revoked, revokedAt, revokedBy
    }`,
    { shareType: SHARE_DOC_TYPE, docId: id },
  );
  return (rows ?? []).filter((r) => isShareId(r?._id) && isShareType(r.docType)).map((r) => toPublicShare(r, now.getTime()));
}

/** Revoke a link at once (the document stays until the purge, for the record). */
export async function revokeShareLink(shareId: string, actor: Actor, now: Date = new Date()): Promise<void> {
  assertActor(actor);
  const id = assertShareId(shareId);
  const client = adminClient();
  const doc = await client.fetch<ShareDoc | null>(`*[_id == $id && _type == $shareType][0]`, { id, shareType: SHARE_DOC_TYPE });
  if (!doc) throw new Error('Bağlantı bulunamadı');
  if (doc.revoked === true) return;
  await client
    .patch(id)
    .set({ revoked: true, revokedAt: now.toISOString(), revokedBy: { id: actor.id, name: actor.name } })
    .commit();
  logActivity(actor, {
    action: SHARE_REVOKE,
    targetId: doc.docId,
    targetType: doc.docType,
    detail: 'Önizleme bağlantısı iptal edildi',
  });
}

/**
 * The share behind a URL token, or null when the token is malformed,
 * unknown, revoked or expired, or the share points at something invalid.
 * Looked up by hash (the token itself is never queried or logged).
 */
export async function resolveShareToken(token: unknown, now: Date = new Date()): Promise<ShareDoc | null> {
  if (!isShareToken(token)) return null;
  const hash = hashShareToken(token);
  let doc: ShareDoc | null;
  try {
    doc = await adminClient().fetch<ShareDoc | null>(
      `*[_type == $shareType && tokenHash == $hash && _id in path("admin.share.*")][0]`,
      { shareType: SHARE_DOC_TYPE, hash },
    );
  } catch (e) {
    console.error('[preview] share lookup failed', e instanceof Error ? e.message : 'unknown');
    return null;
  }
  if (!doc || typeof doc.tokenHash !== 'string' || !sameHash(doc.tokenHash, hash)) return null;
  if (!isShareId(doc._id) || !isContentDocId(doc.docId) || !isShareType(doc.docType)) return null;
  if (doc.revoked === true) return null;
  const exp = Date.parse(doc.expiresAt);
  if (!Number.isFinite(exp) || exp <= now.getTime()) return null;
  return doc;
}

/** Delete links that stopped working more than 30 days ago. For the daily cron. Returns the number deleted. */
export async function purgeShareLinks(now: Date = new Date()): Promise<number> {
  const client = adminClient();
  const rows = await client.fetch<Pick<ShareDoc, '_id' | 'expiresAt' | 'revoked' | 'revokedAt'>[] | null>(
    `*[_type == $shareType && _id in path("admin.share.*")]{_id, expiresAt, revoked, revokedAt}`,
    { shareType: SHARE_DOC_TYPE },
  );
  const ids = (rows ?? []).filter((r) => isShareId(r?._id) && isSharePurgeable(r, now.getTime())).map((r) => r._id);
  if (ids.length === 0) return 0;
  const tx = client.transaction();
  for (const id of ids.slice(0, 200)) tx.delete(id);
  await tx.commit();
  return Math.min(ids.length, 200);
}
