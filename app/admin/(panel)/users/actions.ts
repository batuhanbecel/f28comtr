'use server';

import { revalidatePath } from 'next/cache';

import { assertCan, requireAdmin } from '@/lib/admin/auth';
import {
  createUser,
  deleteUser,
  resetPassword,
  revokeSessions,
  setDisabled,
  unlock,
  updateUser,
} from '@/lib/admin/users';
import type { UserRow } from '@/lib/admin/users.shared';
import { resetUserTwoFactor } from '@/lib/admin/twoFactor';

export type UserActionResult = { ok: true } | { ok: false; error: string };

const message = (e: unknown) => (e instanceof Error ? e.message : 'Beklenmeyen hata.');

function refresh(id?: string) {
  revalidatePath('/admin/users');
  if (id) revalidatePath(`/admin/users/${encodeURIComponent(id)}`);
}

export async function createUserAction(
  input: unknown,
): Promise<{ ok: true; id: string; tempPassword: string } | { ok: false; error: string }> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'users.manage');
    const { id, tempPassword } = await createUser(input, user);
    refresh();
    return { ok: true, id, tempPassword };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function updateUserAction(
  id: string,
  input: unknown,
): Promise<{ ok: true; user: UserRow } | { ok: false; error: string }> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'users.manage');
    const row = await updateUser(id, input, user);
    refresh(id);
    return { ok: true, user: row };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function setUserDisabledAction(id: string, disabled: boolean): Promise<UserActionResult> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'users.manage');
    await setDisabled(id, disabled === true, user);
    refresh(id);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function resetUserPasswordAction(
  id: string,
): Promise<{ ok: true; tempPassword: string } | { ok: false; error: string }> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'users.manage');
    const tempPassword = await resetPassword(id, user);
    refresh(id);
    return { ok: true, tempPassword };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function revokeUserSessionsAction(id: string): Promise<UserActionResult> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'users.manage');
    await revokeSessions(id, user);
    refresh(id);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function unlockUserAction(id: string): Promise<UserActionResult> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'users.manage');
    await unlock(id, user);
    refresh(id);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function deleteUserAction(id: string): Promise<UserActionResult> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'users.manage');
    await deleteUser(id, user);
    refresh();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

/** Removes another user's two-factor authentication (lost phone) and ends their sessions. */
export async function resetUserTwoFactorAction(id: string): Promise<UserActionResult> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'users.manage');
    await resetUserTwoFactor(id, user);
    refresh(id);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}
