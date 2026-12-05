'use server';

import { assertCan, requireAdmin } from '@/lib/admin/auth';
import { deleteMessages, markRead, setStatus } from '@/lib/admin/messages';
import type { MessageStatus } from '@/lib/admin/messages.shared';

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
