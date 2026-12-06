'use server';

import { assertCan, requireAdmin } from '@/lib/admin/auth';
import {
  deleteMessages,
  deleteMessagesByEmail,
  exportMessagesByEmail,
  exportMessagesCsv,
  findMessagesByEmail,
  markRead,
  setStatus,
} from '@/lib/admin/messages';
import { isMessageTab, type MessageRow, type MessageStatus } from '@/lib/admin/messages.shared';
import type { ActionResult } from '@/lib/admin/types';

interface Outcome {
  ok: boolean;
  error?: string;
  count?: number;
}

const message = (e: unknown) => (e instanceof Error ? e.message : 'Beklenmeyen hata.');

export async function setMessageStatusAction(ids: string[], status: MessageStatus): Promise<Outcome> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'messages.manage');
    return { ok: true, count: await setStatus(ids, status, user) };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

/** Called once from the detail page on mount; a no-op for messages that are not unread. */
export async function markReadAction(id: string): Promise<Outcome> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'messages.manage');
    await markRead(id, user);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function deleteMessagesAction(ids: string[]): Promise<Outcome> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'messages.delete');
    const r = await deleteMessages(ids, user);
    return { ok: true, count: r.deleted };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

/** CSV of the list's current tab + search. The client turns the text into a download. */
export async function exportMessagesCsvAction(input: {
  status?: string;
  q?: string;
}): Promise<ActionResult<{ csv: string; count: number; truncated: boolean }>> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'messages.export');
    const status = isMessageTab(input?.status) ? input.status : 'inbox';
    const q = typeof input?.q === 'string' ? input.q.slice(0, 80) : '';
    return { ok: true, data: await exportMessagesCsv({ status, q }, user) };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

/* ── KVKK tool ───────────────────────────────────────────────────────────── */

export async function findMessagesByEmailAction(email: string): Promise<ActionResult<MessageRow[]>> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'messages.export');
    return { ok: true, data: await findMessagesByEmail(email, user) };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function exportMessagesByEmailAction(email: string): Promise<ActionResult<{ json: string; count: number }>> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'messages.export');
    return { ok: true, data: await exportMessagesByEmail(email, user) };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function deleteMessagesByEmailAction(email: string, expected: number): Promise<Outcome> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'messages.delete');
    return { ok: true, count: await deleteMessagesByEmail(email, expected, user) };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}
