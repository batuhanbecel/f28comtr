'use server';

import { redirect } from 'next/navigation';

import { clientIp } from '@/lib/admin/loginGuard';
import { resetPasswordWithToken } from '@/lib/admin/passwordReset';

export interface ResetState {
  error?: string;
  /** The link is unusable (expired, used, account changed): show "Yeni bağlantı iste". */
  invalid?: boolean;
}

/** New password from an e-mailed link (public, no session). Success → /admin/login with a notice. */
export async function resetPasswordAction(_prev: ResetState, formData: FormData): Promise<ResetState> {
  const token = formData.get('token');
  const next = formData.get('password');
  const confirm = formData.get('confirm');
  try {
    const res = await resetPasswordWithToken(token, next, confirm, await clientIp());
    if (!res.ok) return { error: res.error, ...(res.invalid ? { invalid: true } : {}) };
  } catch (err) {
    console.error('[admin/reset] failed', err instanceof Error ? err.message : 'unknown');
    return { error: 'Şifre şu an değiştirilemiyor. Biraz sonra tekrar deneyin.' };
  }
  redirect('/admin/login?sifre=yeni');
}
