import 'server-only';

import { cookies } from 'next/headers';

import type { AdminRole } from './permissions';
import { ADMIN_COOKIE, createSessionToken } from './session';

/** Signs the user in: writes the session cookie. Callers have proven the identity (and the second factor). */
export async function startSession(p: { sub: string; role: AdminRole; tv: number; pw?: string }): Promise<void> {
  const { token, expires } = await createSessionToken(p);
  (await cookies()).set(ADMIN_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    // Lax, not Strict: a link in an e-mail or chat has to open signed in. Changes are POSTs, which Lax never sends from other sites.
    sameSite: 'lax',
    path: '/',
    expires,
  });
}
