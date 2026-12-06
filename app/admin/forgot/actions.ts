'use server';

import { clientIp } from '@/lib/admin/loginGuard';
import { requestPasswordReset } from '@/lib/admin/passwordReset';

export interface ForgotState {
  error?: string;
  /** Set after a request was accepted (same text whether or not the address exists). */
  message?: string;
}

/** "Şifremi unuttum": public (no session), rate limited per IP and per address. */
export async function requestResetAction(_prev: ForgotState, formData: FormData): Promise<ForgotState> {
  const email = formData.get('email');
  try {
    const res = await requestPasswordReset(typeof email === 'string' ? email : '', await clientIp());
    return res.ok ? { message: res.message } : { error: res.error };
  } catch (err) {
    console.error('[admin/forgot] failed', err instanceof Error ? err.message : 'unknown');
    return { error: 'İstek şu an gönderilemiyor. Biraz sonra tekrar deneyin.' };
  }
}
