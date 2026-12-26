import 'server-only';

import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

import { logActivity } from '@/lib/admin/activity';
import type { AdminUser } from '@/lib/admin/auth';
import { adminClient } from '@/lib/admin/client';
import { hashPassword, verifyPassword } from '@/lib/admin/password';
import { can } from '@/lib/admin/permissions';
import { getAdminConfig } from '@/lib/admin/session';

import { closeFolder, createTransferFolder, listTransferFiles, openUpload, shareFolder, uploadState, type UploadState } from './drive';
import {
  isFileKey,
  isTransferId,
  isTransferToken,
  TRANSFER_ABANDONED_DAYS,
  TRANSFER_DOC_TYPE,
  TRANSFER_ID_PREFIX,
  transferExpiry,
  transferLink,
  type TransferFile,
  type TransferInput,
  type TransferSummary,
} from './shared';

type Actor = Pick<AdminUser, 'id' | 'name' | 'role'>;

export interface TransferDoc {
  _id: string;
  _type: typeof TRANSFER_DOC_TYPE;
  status: 'uploading' | 'ready';
  title: string;
  message: string;
  files: TransferFile[];
  totalSize: number;
  folderId: string;
  permissionId?: string;
  tokenHash: string;
  passwordHash?: string;
  recipients: string[];
  days: number;
  createdBy: { id: string; name: string };
  createdAt: string;
  expiresAt: string;
  downloads: number;
}

function sign(input: string): Buffer {
  const config = getAdminConfig();
  if (!config) throw new Error('Panel yapılandırılmamış.');
  return createHmac('sha256', config.secret).update(input, 'utf8').digest();
}

/**
 * The link token is derived from the id, so the sender can copy the link
 * again later while the dataset holds only its hash.
 */
export function transferToken(id: string): string {
  return sign(`transfer-link:${id}`).toString('base64url');
}

const hashToken = (token: string) => createHash('sha256').update(token, 'utf8').digest('hex');

function assertSender(actor: Actor): void {
  if (!can(actor.role, 'transfer.send')) throw new Error('Bu işlem için yetkiniz yok.');
}

/** A transfer its sender (or a manager) may change. */
async function loadOwn(id: unknown, actor: Actor): Promise<TransferDoc> {
  assertSender(actor);
  if (!isTransferId(id)) throw new Error('Geçersiz transfer.');
  const doc = await adminClient().fetch<TransferDoc | null>(`*[_id == $id && _type == $type][0]`, { id, type: TRANSFER_DOC_TYPE });
  if (!doc || (doc.createdBy.id !== actor.id && !can(actor.role, 'transfer.manage'))) throw new Error('Transfer bulunamadı.');
  return doc;
}

export async function createTransfer(input: TransferInput, actor: Actor, now = new Date()): Promise<{ id: string; keys: string[] }> {
  assertSender(actor);
  const id = `${TRANSFER_ID_PREFIX}${randomUUID()}`;
  const passwordHash = input.password ? await hashPassword(input.password) : undefined;
  const folderId = await createTransferFolder(`${now.toISOString().slice(0, 10)} ${input.title}`);
  const doc: TransferDoc = {
    _id: id,
    _type: TRANSFER_DOC_TYPE,
    status: 'uploading',
    title: input.title,
    message: input.message,
    files: input.files.map((f, i) => ({ _key: `f${i}`, ...f })),
    totalSize: input.files.reduce((n, f) => n + f.size, 0),
    folderId,
    tokenHash: hashToken(transferToken(id)),
    ...(passwordHash ? { passwordHash } : {}),
    recipients: input.recipients,
    days: input.days,
    createdBy: { id: actor.id, name: actor.name },
    createdAt: now.toISOString(),
    expiresAt: transferExpiry(now, input.days),
    downloads: 0,
  };
  try {
    await adminClient().create(doc);
  } catch (err) {
    // Without its document nothing would ever clean the folder up.
    await closeFolder(folderId).catch(() => undefined);
    throw err;
  }
  return { id, keys: doc.files.map((f) => f._key) };
}

function fileOf(doc: TransferDoc, key: unknown): TransferFile {
  const file = isFileKey(key) ? doc.files.find((f) => f._key === key) : undefined;
  if (!file) throw new Error('Dosya bulunamadı.');
  return file;
}

export async function startUpload(id: unknown, key: unknown, origin: string, actor: Actor): Promise<string> {
  const doc = await loadOwn(id, actor);
  if (doc.status !== 'uploading') throw new Error('Bu transfer zaten tamamlandı.');
  const file = fileOf(doc, key);
  return openUpload({ key: file._key, name: file.name, size: file.size, mime: file.mime }, doc.folderId, origin);
}

export async function checkUpload(id: unknown, key: unknown, uri: string, actor: Actor): Promise<UploadState> {
  const file = fileOf(await loadOwn(id, actor), key);
  return uploadState(uri, file.size);
}

/** Verifies every file in Drive (never the browser's word), opens the folder link and starts the clock. */
export async function finishTransfer(id: unknown, actor: Actor, now = new Date()): Promise<{ doc: TransferDoc; token: string }> {
  const doc = await loadOwn(id, actor);
  const token = transferToken(doc._id);
  if (doc.status === 'ready') return { doc, token };

  const uploaded = await listTransferFiles(doc.folderId);
  const files = doc.files.map((f) => {
    const match = uploaded.find((u) => u.key === f._key && u.size === f.size);
    if (!match) throw new Error(`“${f.name}” eksik yüklenmiş. Tekrar deneyin.`);
    return { ...f, driveId: match.id };
  });
  const permissionId = await shareFolder(doc.folderId);
  const patch = { status: 'ready' as const, files, permissionId, expiresAt: transferExpiry(now, doc.days) };
  await adminClient().patch(doc._id).set(patch).commit();
  logActivity(actor, { action: 'transfer_send', label: doc.title, detail: `${files.length} dosya` });
  return { doc: { ...doc, ...patch }, token };
}

/** Closes the Drive link, trashes the folder, then drops the record. */
async function remove(doc: Pick<TransferDoc, '_id' | 'folderId' | 'permissionId'>): Promise<void> {
  await closeFolder(doc.folderId, doc.permissionId);
  await adminClient().delete(doc._id);
}

export async function deleteTransfer(id: unknown, actor: Actor): Promise<void> {
  const doc = await loadOwn(id, actor);
  await remove(doc);
  if (doc.status === 'ready') logActivity(actor, { action: 'transfer_delete', label: doc.title });
}

/** The sender's live transfers, newest first; managers see everyone's. */
export async function listTransfers(actor: Actor, origin: string | null, now = new Date()): Promise<TransferSummary[]> {
  assertSender(actor);
  const rows = await adminClient().fetch<(Omit<TransferDoc, 'files' | 'passwordHash'> & { fileCount: number; hasPassword: boolean })[]>(
    `*[_type == $type && status == "ready" && expiresAt > $now && ($all || createdBy.id == $me)] | order(createdAt desc)[0...100]{
      _id, title, totalSize, downloads, createdAt, expiresAt, createdBy, tokenHash,
      "fileCount": count(files), "hasPassword": defined(passwordHash)
    }`,
    { type: TRANSFER_DOC_TYPE, now: now.toISOString(), me: actor.id, all: can(actor.role, 'transfer.manage') },
  );
  return (rows ?? []).map((r) => {
    const token = transferToken(r._id);
    return {
      id: r._id,
      title: r.title,
      // A changed ADMIN_SESSION_SECRET derives another token; the old link still works but can't be shown.
      link: hashToken(token) === r.tokenHash ? transferLink(token, origin) : null,
      fileCount: r.fileCount,
      totalSize: r.totalSize,
      downloads: r.downloads ?? 0,
      hasPassword: r.hasPassword,
      createdAt: r.createdAt,
      expiresAt: r.expiresAt,
      createdBy: r.createdBy.name,
    };
  });
}

/** The transfer behind a public link; null when unknown, unfinished or expired. */
export async function resolveTransfer(token: unknown, now = new Date()): Promise<TransferDoc | null> {
  if (!isTransferToken(token)) return null;
  const doc = await adminClient().fetch<TransferDoc | null>(`*[_type == $type && tokenHash == $hash && status == "ready"][0]`, {
    type: TRANSFER_DOC_TYPE,
    hash: hashToken(token),
  });
  if (!doc || !isTransferId(doc._id)) return null;
  return Date.parse(doc.expiresAt) > now.getTime() ? doc : null;
}

export async function countDownload(id: string): Promise<void> {
  await adminClient().patch(id).setIfMissing({ downloads: 0 }).inc({ downloads: 1 }).commit({ visibility: 'async' });
}

/* ── password ─────────────────────────────────────────────────────────── */

export const unlockCookieName = (doc: Pick<TransferDoc, '_id'>) => `f28_transfer_${doc._id.slice(TRANSFER_ID_PREFIX.length, TRANSFER_ID_PREFIX.length + 8)}`;

/** Cookie value proving the password was given; bound to this transfer and this password. */
export function unlockValue(doc: Pick<TransferDoc, '_id' | 'passwordHash'>): string {
  return sign(`transfer-unlock:${doc._id}:${doc.passwordHash ?? ''}`).toString('base64url');
}

export function isUnlocked(doc: Pick<TransferDoc, '_id' | 'passwordHash'>, cookie: string | undefined): boolean {
  if (!doc.passwordHash) return true;
  if (!cookie) return false;
  const given = Buffer.from(cookie);
  const expected = Buffer.from(unlockValue(doc));
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function checkTransferPassword(doc: TransferDoc, password: string): Promise<boolean> {
  return Boolean(doc.passwordHash) && verifyPassword(password, doc.passwordHash as string);
}

/* ── cron ─────────────────────────────────────────────────────────────── */

/** Expired transfers and uploads that never finished. A failure leaves the record for the next run. */
export async function purgeTransfers(now = new Date()): Promise<number> {
  const rows = await adminClient().fetch<Pick<TransferDoc, '_id' | 'folderId' | 'permissionId'>[] | null>(
    `*[_type == $type && ((status == "ready" && expiresAt <= $now) || (status == "uploading" && createdAt <= $abandoned))][0...50]{_id, folderId, permissionId}`,
    {
      type: TRANSFER_DOC_TYPE,
      now: now.toISOString(),
      abandoned: new Date(now.getTime() - TRANSFER_ABANDONED_DAYS * 86_400_000).toISOString(),
    },
  );
  let done = 0;
  let failure: unknown;
  for (const row of rows ?? []) {
    try {
      await remove(row);
      done += 1;
    } catch (err) {
      failure = err;
    }
  }
  if (failure) throw failure;
  return done;
}
