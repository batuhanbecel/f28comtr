'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

import { requireAdmin } from '@/lib/admin/auth';
import { ADMIN_COOKIE, createSessionToken } from '@/lib/admin/session';
import { changeOwnPassword, revokeSessions, updateOwnName } from '@/lib/admin/users';

export type ProfileResult = { ok: true } | { ok: false; error: string };

const message = (e: unknown) => (e instanceof Error ? e.message : 'Beklenmeyen hata.');

/** Same cookie flags as the login action. */
async function setSessionCookie(p: { sub: string; role: 'admin' | 'editor' | 'author'; tv: number }): Promise<void> {
  const { token, expires } = await createSessionToken(p);
  (await cookies()).set(ADMIN_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/',
    expires,
  });
}

export async function updateProfileNameAction(name: unknown): Promise<ProfileResult & { name?: string }> {
  const user = await requireAdmin();
  try {
    const saved = await updateOwnName(user, name);
    return { ok: true, name: saved };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

/**
 * Own password change. Every other session ends (tokenVersion + 1); this
 * one continues because the cookie is re-issued with the new version.
 */
export async function changePasswordAction(input: {
  current: unknown;
  next: unknown;
  confirm: unknown;
}): Promise<ProfileResult> {
  const user = await requireAdmin();
  try {
    const res = await changeOwnPassword(user, input?.current, input?.next, input?.confirm);
    if (!res.ok) return res;
    await setSessionCookie({ sub: res.sub, role: res.role, tv: res.tokenVersion });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

/** Signs this user out everywhere, including here. */
export async function revokeOwnSessionsAction(): Promise<ProfileResult> {
  const user = await requireAdmin();
  try {
    if (user.isOwner) {
      return { ok: false, error: 'Sahip oturumları ADMIN_PASSWORD değiştirilerek kapatılır.' };
    }
    await revokeSessions(user.id, user);
  } catch (e) {
    return { ok: false, error: message(e) };
  }
  (await cookies()).delete({ name: ADMIN_COOKIE, path: '/' });
  redirect('/admin/login');
}
