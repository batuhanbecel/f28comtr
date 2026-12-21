'use server';

import { assertCan, requireAdmin } from '@/lib/admin/auth';
import type { SocialAccountRow } from '@/lib/admin/social.shared';
import { addSocialAccount, removeSocialAccount, replaceSocialToken } from '@/lib/admin/socialAccounts';
import type { ActionResult } from '@/lib/admin/types';

const message = (e: unknown) => (e instanceof Error ? e.message : 'Beklenmeyen hata.');

export async function addAccountAction(token: string): Promise<ActionResult<SocialAccountRow>> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'social.accounts');
    return { ok: true, data: await addSocialAccount(token, user) };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function replaceTokenAction(id: string, token: string): Promise<ActionResult> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'social.accounts');
    await replaceSocialToken(String(id), token, user);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function removeAccountAction(id: string): Promise<ActionResult> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'social.accounts');
    await removeSocialAccount(String(id), user);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}
