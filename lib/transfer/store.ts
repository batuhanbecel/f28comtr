import 'server-only';

import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

import { logActivity } from '@/lib/admin/activity';
import type { AdminUser } from '@/lib/admin/auth';
import { adminClient } from '@/lib/admin/client';
import { hashPassword, verifyPassword } from '@/lib/admin/password';
import { can } from '@/lib/admin/permissions';
import { getAdminConfig } from '@/lib/admin/session';

import { closeFolder, createTransferFolder, listTransferFiles, openUpload, restoreFolder, shareFolder, uploadState, type UploadState } from './drive';
import {
  isFileKey,
  isTransferId,
  isTransferToken,
  TRANSFER_ABANDONED_DAYS,
  TRANSFER_DOC_TYPE,
  TRANSFER_ID_PREFIX,
  TRANSFER_RECOVER_DAYS,
  transferExpiry,
  transferLink,
  type TransferChange,
  type TransferFile,
  type TransferInput,
  type TransferSummary,
} from './shared';

type Actor = Pick<AdminUser, 'id' | 'name' | 'role'>;

export interface TransferDoc {
  _id: string;
  _type: typeof TRANSFER_DOC_TYPE;
  /** `closed`: past its last day, the folder is in Drive's trash and can be reopened for a while. */
  status: 'uploading' | 'ready' | 'closed';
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
  previews?: number;
  closedAt?: string;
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
  for (let n = 0; ; n++) {
    const token = sign(`transfer-short:${n}:${id}`).toString('base64').replace(/[^A-Za-z0-9]/g, '').slice(0, 10);
    if (isTransferToken(token)) return token;
  }
}

/** Transfers from before the short links keep the address their recipients have. */
const longToken = (id: string) => sign(`transfer-link:${id}`).toString('base64url');

/** The token a transfer was stored with; null once a changed ADMIN_SESSION_SECRET derives others. */
function linkToken(doc: Pick<TransferDoc, '_id' | 'tokenHash'>): string | null {
  return [transferToken(doc._id), longToken(doc._id)].find((t) => hashToken(t) === doc.tokenHash) ?? null;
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

export async function createTransfer(input: TransferInput, actor: Actor, now = new Date()): Promise<{ id: string; keys: string[]; token: string }> {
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
  // The sender may pass the link on while the files are still uploading (pendingTransfer).
  return { id, keys: doc.files.map((f) => f._key), token: transferToken(id) };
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
  const token = linkToken(doc);
  if (!token) throw new Error('Bağlantı oluşturulamadı. Dosyaları yeniden gönderin.');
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
  if (doc.status !== 'uploading') logActivity(actor, { action: 'transfer_delete', label: doc.title });
}

/** Title, last day or password of a sent transfer. A new last day also reopens an expired one. */
export async function updateTransfer(id: unknown, change: TransferChange, actor: Actor, now = new Date()): Promise<void> {
  const doc = await loadOwn(id, actor);
  if (doc.status === 'uploading') throw new Error('Transfer henüz tamamlanmadı.');
  const set: Partial<TransferDoc> = {};
  const unset: string[] = [];
  if (change.title !== undefined) set.title = change.title;
  if (change.password) set.passwordHash = await hashPassword(change.password);
  else if (change.password === '') unset.push('passwordHash');
  if (change.days !== undefined) {
    set.days = change.days;
    set.expiresAt = transferExpiry(now, change.days);
    if (doc.status === 'closed') {
      if (!(await restoreFolder(doc.folderId))) throw new Error('Google bu dosyaları kalıcı olarak silmiş. Yeniden yüklemeniz gerekiyor.');
      set.permissionId = await shareFolder(doc.folderId);
      set.status = 'ready';
      unset.push('closedAt');
    }
  }
  await adminClient().patch(doc._id).set(set).unset(unset).commit();
  logActivity(actor, { action: 'transfer_update', label: set.title ?? doc.title });
}

/** The sender's transfers, newest first, with the expired ones that can still be reopened; managers see everyone's. */
export async function listTransfers(actor: Actor, origin: string | null, now = new Date()): Promise<TransferSummary[]> {
  assertSender(actor);
  const rows = await adminClient().fetch<(Omit<TransferDoc, 'passwordHash'> & { hasPassword: boolean })[]>(
    `*[_type == $type && status in ["ready", "closed"] && ($all || createdBy.id == $me)] | order(createdAt desc)[0...300]{
      _id, status, title, message, recipients, totalSize, downloads, previews, createdAt, expiresAt, createdBy, tokenHash,
      files[]{_key, name, size, mime}, "hasPassword": defined(passwordHash)
    }`,
    { type: TRANSFER_DOC_TYPE, me: actor.id, all: can(actor.role, 'transfer.manage') },
  );
  return (rows ?? []).map((r) => {
    const token = linkToken(r);
    return {
      id: r._id,
      title: r.title,
      // Without a token the old link still works but can't be shown.
      link: token ? transferLink(token, origin) : null,
      message: r.message ?? '',
      recipients: r.recipients ?? [],
      files: r.files,
      totalSize: r.totalSize,
      downloads: r.downloads ?? 0,
      previews: r.previews ?? 0,
      expired: r.status === 'closed' || Date.parse(r.expiresAt) <= now.getTime(),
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

/** A link whose files are still uploading; null otherwise. The title stays empty behind a password. */
export async function pendingTransfer(token: unknown): Promise<{ title: string } | null> {
  if (!isTransferToken(token)) return null;
  return adminClient().fetch<{ title: string } | null>(
    `*[_type == $type && tokenHash == $hash && status == "uploading"][0]{"title": select(defined(passwordHash) => "", title)}`,
    { type: TRANSFER_DOC_TYPE, hash: hashToken(token) },
  );
}

export async function countUse(id: string, field: 'downloads' | 'previews'): Promise<void> {
  await adminClient().patch(id).setIfMissing({ [field]: 0 }).inc({ [field]: 1 }).commit({ visibility: 'async' });
}

/** The team member who sent it, or a manager: needs no password and is not counted. */
export function isTransferTeam(doc: Pick<TransferDoc, 'createdBy'>, user: Pick<AdminUser, 'id' | 'role'> | null): boolean {
  return Boolean(user && can(user.role, 'transfer.send') && (doc.createdBy.id === user.id || can(user.role, 'transfer.manage')));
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

/**
 * Closes expired transfers (they stay listed while Google's trash can give them back), then drops
 * old closed ones and uploads that never finished. A failure leaves the record for the next run.
 */
export async function purgeTransfers(now = new Date()): Promise<number> {
  const rows = await adminClient().fetch<Pick<TransferDoc, '_id' | 'status' | 'folderId' | 'permissionId'>[] | null>(
    `*[_type == $type && ((status == "ready" && expiresAt <= $now) || (status == "closed" && closedAt <= $gone) || (status == "uploading" && createdAt <= $abandoned))][0...50]{_id, status, folderId, permissionId}`,
    {
      type: TRANSFER_DOC_TYPE,
      now: now.toISOString(),
      gone: new Date(now.getTime() - TRANSFER_RECOVER_DAYS * 86_400_000).toISOString(),
      abandoned: new Date(now.getTime() - TRANSFER_ABANDONED_DAYS * 86_400_000).toISOString(),
    },
  );
  let done = 0;
  let failure: unknown;
  for (const row of rows ?? []) {
    try {
      if (row.status === 'ready') {
        await closeFolder(row.folderId, row.permissionId);
        await adminClient().patch(row._id).set({ status: 'closed', closedAt: now.toISOString() }).commit();
      } else {
        await remove(row);
      }
      done += 1;
    } catch (err) {
      failure = err;
    }
  }
  if (failure) throw failure;
  return done;
}
