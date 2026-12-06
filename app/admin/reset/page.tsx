import Link from 'next/link';
import type { Metadata } from 'next';

import { peekResetToken, RESET_INVALID_MESSAGE } from '@/lib/admin/passwordReset';

import { ResetForm } from './ResetForm';
import '../login/login.css';

// The link token is in the URL: never send it on as a Referer.
export const metadata: Metadata = { title: 'Yeni şifre', referrer: 'no-referrer' };

export default async function AdminResetPage({ searchParams }: { searchParams: Promise<{ t?: string | string[] }> }) {
  const { t } = await searchParams;
  const token = typeof t === 'string' ? t : '';
  const check = token ? await peekResetToken(token) : ({ ok: false } as const);

  return (
    <main className="a-center">
      <div className="a-auth">
        <p className="a-eyebrow">
          <span className="a-mono">f/2.8</span> Panel
        </p>
        <h1 className="a-h1">Yeni şifre</h1>
        {check.ok ? (
          <>
            <p className="a-muted">Hesabınız için yeni bir şifre belirleyin.</p>
            <ResetForm token={token} email={check.email} />
          </>
        ) : (
          <>
            <p className="a-login-notice a-login-notice--warn" role="alert">
              {RESET_INVALID_MESSAGE}
            </p>
            <p className="a-fine">
              <Link className="a-link a-login-link" href="/admin/forgot">
                Yeni bağlantı iste
              </Link>
            </p>
          </>
        )}
        <p className="a-fine">
          <Link className="a-link a-login-link" href="/admin/login">
            Girişe dön
          </Link>
        </p>
      </div>
    </main>
  );
}
