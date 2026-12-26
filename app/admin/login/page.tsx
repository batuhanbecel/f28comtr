import Link from 'next/link';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { hasAdminSession } from '@/lib/admin/auth';
import { googleLoginHref, googleLoginMessage, isGoogleLoginConfigured } from '@/lib/admin/googleLogin';
import { safeAdminNext } from '@/lib/admin/session';
import { readPendingTwoFactor } from '@/lib/admin/twoFactor';

import { LoginForm } from './LoginForm';
import { TwoFactorForm } from './TwoFactorForm';
import './login.css';

export const metadata: Metadata = { title: 'Giriş' };

export default async function AdminLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[]; dogrulama?: string | string[]; sifre?: string | string[]; google?: string | string[] }>;
}) {
  const sp = await searchParams;
  const next = safeAdminNext(typeof sp.next === 'string' ? sp.next : null);
  if (await hasAdminSession()) redirect(next);

  // Password accepted, code still owed (signed 5-minute cookie, not a session).
  const pending = await readPendingTwoFactor();
  if (pending) {
    return (
      <main className="a-center">
        <div className="a-auth">
          <p className="a-eyebrow">
            <span className="a-mono">f/2.8</span> Panel
          </p>
          <h1 className="a-h1">Doğrulama</h1>
          <p className="a-muted">Kimlik doğrulama uygulamanızdaki 6 haneli kodu girin.</p>
          <TwoFactorForm />
        </div>
      </main>
    );
  }

  const notice =
    sp.dogrulama === 'sure'
      ? 'Doğrulama süresi doldu. Yeniden giriş yapın.'
      : sp.sifre === 'yeni'
        ? 'Şifreniz değiştirildi. Yeni şifrenizle giriş yapın.'
        : googleLoginMessage(sp.google);

  return (
    <main className="a-center">
      <div className="a-auth">
        <p className="a-eyebrow">
          <span className="a-mono">f/2.8</span> Panel
        </p>
        <h1 className="a-h1">Giriş</h1>
        <p className="a-muted">İçerik paneline erişmek için e-posta adresinizi ve şifrenizi girin.</p>
        {notice ? (
          <p className="a-login-notice" role="status">
            {notice}
          </p>
        ) : null}
        {isGoogleLoginConfigured() ? (
          <>
            {/* Not a <Link>: a prefetch would start a sign-in of its own. */}
            <a className="a-btn a-btn--primary a-btn--block" href={googleLoginHref(next)}>
              Google ile giriş yap
            </a>
            <p className="a-fine">Şirket hesabınız yoksa e-posta ve şifreyle girin.</p>
          </>
        ) : null}
        <LoginForm next={next} />
        <p className="a-fine">
          <Link className="a-link a-login-link" href="/admin/forgot">
            Şifremi unuttum
          </Link>
        </p>
        <p className="a-fine">
          Sorun mu var?{' '}
          <Link className="a-link" href="/studio">
            Studio
          </Link>{' '}
          hâlâ kullanılabilir.
        </p>
      </div>
    </main>
  );
}
