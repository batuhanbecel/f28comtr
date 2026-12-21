'use server';

import { assertCan, requireAdmin } from '@/lib/admin/auth';
import {
  createSocialPost,
  deleteSocialPost,
  markSocialPublished,
  publishSocialNow,
  scheduleSocialPost,
  unscheduleSocialPost,
  updateSocialPost,
} from '@/lib/admin/social';
import type { SocialStatus } from '@/lib/admin/social.shared';
import type { ActionResult } from '@/lib/admin/types';

const message = (e: unknown) => (e instanceof Error ? e.message : 'Beklenmeyen hata.');

export async function createSocialAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'social.edit');
    return { ok: true, data: await createSocialPost(input, user) };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function saveSocialAction(id: string, input: unknown): Promise<ActionResult<{ status: SocialStatus }>> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'social.edit');
    return { ok: true, data: await updateSocialPost(String(id), input, user) };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function scheduleSocialAction(id: string, runAt: string): Promise<ActionResult> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'social.publish');
    await scheduleSocialPost(String(id), String(runAt ?? ''), user);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function unscheduleSocialAction(id: string): Promise<ActionResult> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'social.publish');
    await unscheduleSocialPost(String(id), user);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function publishNowAction(id: string): Promise<ActionResult<{ outcome: string }>> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'social.publish');
    const outcome = await publishSocialNow(String(id), user);
    if (outcome === 'failed') return { ok: false, error: 'Paylaşılamadı; ayrıntı sayfada görünür.' };
    return { ok: true, data: { outcome } };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function markPublishedAction(id: string, permalink: string): Promise<ActionResult> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'social.publish');
    await markSocialPublished(String(id), String(permalink ?? ''), user);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function deleteSocialAction(id: string): Promise<ActionResult> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'social.edit');
    await deleteSocialPost(String(id), user);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}
