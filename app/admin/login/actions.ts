'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

import {
  clearLoginFailures,
  clientIp,
  loginBlockedFor,
  passwordMatches,
  recordLoginFailure,
} from '@/lib/admin/auth';
import { ADMIN_COOKIE, createSessionToken, isAdminConfigured, safeAdminNext } from '@/lib/admin/session';

export interface LoginState {
  error?: string;
}

const FAILURE_DELAY_MS = 400;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function loginAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  if (!isAdminConfigured()) return { error: 'Panel yapılandırılmamış.' };

  const ip = await clientIp();
  const blocked = loginBlockedFor(ip);
  if (blocked > 0) {
    await sleep(FAILURE_DELAY_MS);
    return { error: `Çok fazla hatalı deneme. ${blocked} dakika sonra tekrar deneyin.` };
  }

  const password = formData.get('password');
  if (typeof password !== 'string' || password.length === 0 || password.length > 256 || !(await passwordMatches(password))) {
    recordLoginFailure(ip);
    await sleep(FAILURE_DELAY_MS);
    return { error: 'Şifre hatalı.' };
  }

  clearLoginFailures(ip);
  const { token, expires } = await createSessionToken();
  (await cookies()).set(ADMIN_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/',
    expires,
  });
  const next = formData.get('next');
  redirect(safeAdminNext(typeof next === 'string' ? next : null));
}
