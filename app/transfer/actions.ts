'use server';

import { cookies, headers } from 'next/headers';
import { after } from 'next/server';

import { assertCan, getAdminUser, requireAdmin } from '@/lib/admin/auth';
import type { ActionResult } from '@/lib/admin/types';
import { checkRateLimit } from '@/lib/rateLimit';
import { DriveError, type UploadState } from '@/lib/transfer/drive';
import { mailTransfer } from '@/lib/transfer/mail';
import { prepareLargePictures } from '@/lib/transfer/picture';
import { sanitizeTransferChange, sanitizeTransferInput, transferLink } from '@/lib/transfer/shared';
import {
  checkTransferPassword,
  checkUpload,
  countUse,
  createTransfer,
  deleteTransfer,
  finishTransfer,
  isTransferTeam,
  isUnlocked,
  resolveTransfer,
  startUpload,
  unlockCookieName,
  unlockValue,
  updateTransfer,
} from '@/lib/transfer/store';

function failure(scope: string, err: unknown): { ok: false; error: string } {
  const detail = err instanceof DriveError ? `${err.status} ${err.reason}` : err instanceof Error ? err.message : 'unknown';
  console.error(`[transfer] ${scope} failed`, detail);
  return { ok: false, error: err instanceof Error ? err.message : 'İşlem tamamlanamadı.' };
}

async function pageOrigin(): Promise<string> {
  // Next already refuses a server action whose Origin differs from the host.
  const origin = (await headers()).get('origin');
  if (!origin) throw new Error('İstek kaynağı okunamadı.');
  return origin;
}

export async function createTransferAction(raw: unknown): Promise<ActionResult<{ id: string; keys: string[]; link: string }>> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'transfer.send');
    const input = sanitizeTransferInput(raw);
    if (typeof input === 'string') return { ok: false, error: input };
    const origin = await pageOrigin();
    const { id, keys, token } = await createTransfer(input, user);
    return { ok: true, data: { id, keys, link: transferLink(token, origin) } };
  } catch (err) {
    return failure('create', err);
  }
}

export async function startUploadAction(id: string, key: string): Promise<ActionResult<string>> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'transfer.send');
    return { ok: true, data: await startUpload(id, key, await pageOrigin(), user) };
  } catch (err) {
    return failure('start', err);
  }
}

export async function checkUploadAction(id: string, key: string, uri: string): Promise<{ ok: true; data: UploadState } | { ok: false; error: string }> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'transfer.send');
    return { ok: true, data: await checkUpload(id, key, String(uri), user) };
  } catch (err) {
    return failure('check', err);
  }
}

export async function finishTransferAction(id: string): Promise<ActionResult<{ link: string; expiresAt: string; mailFailed: string[] }>> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'transfer.send');
    const { doc, token } = await finishTransfer(id, user);
    after(() => prepareLargePictures(doc.files));
    const link = transferLink(token, await pageOrigin());
    const mailFailed = doc.recipients.length > 0 ? await mailTransfer(doc, link) : [];
    return { ok: true, data: { link, expiresAt: doc.expiresAt, mailFailed } };
  } catch (err) {
    return failure('finish', err);
  }
}

export async function deleteTransferAction(id: string): Promise<ActionResult> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'transfer.send');
    await deleteTransfer(id, user);
    return { ok: true };
  } catch (err) {
    return failure('delete', err);
  }
}

export async function updateTransferAction(id: string, raw: unknown): Promise<ActionResult> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'transfer.send');
    const change = sanitizeTransferChange(raw);
    if (typeof change === 'string') return { ok: false, error: change };
    await updateTransfer(id, change, user);
    return { ok: true };
  } catch (err) {
    return failure('update', err);
  }
}

/** Public: a client opened the preview. The team's own looks are not counted. */
export async function countPreviewAction(token: string): Promise<void> {
  const doc = await resolveTransfer(token);
  if (!doc || !isUnlocked(doc, (await cookies()).get(unlockCookieName(doc))?.value)) return;
  if (isTransferTeam(doc, await getAdminUser())) return;
  if (!checkRateLimit(`transfer-preview:${doc._id}`, { windowMs: 60_000, max: 30 }).success) return;
  await countUse(doc._id, 'previews').catch(() => undefined);
}

export interface UnlockState {
  error?: 'wrong' | 'limited';
  ok?: boolean;
}

/** Public: a client gives the password of a protected transfer. */
export async function unlockTransferAction(token: string, _prev: UnlockState, form: FormData): Promise<UnlockState> {
  const doc = await resolveTransfer(token);
  if (!doc?.passwordHash) return { error: 'wrong' };
  if (!checkRateLimit(`transfer:${doc._id}`, { windowMs: 10 * 60_000, max: 20 }).success) return { error: 'limited' };
  if (!(await checkTransferPassword(doc, String(form.get('password') ?? '')))) return { error: 'wrong' };
  (await cookies()).set(unlockCookieName(doc), unlockValue(doc), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 24 * 60 * 60,
  });
  return { ok: true };
}
