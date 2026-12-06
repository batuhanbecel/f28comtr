import Link from 'next/link';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { isSmtpConfigured } from '@/lib/contactMail';
import { hasAdminSession } from '@/lib/admin/auth';
import { SMTP_MISSING_MESSAGE } from '@/lib/admin/passwordReset';

import { ForgotForm } from './ForgotForm';
import '../login/login.css';

export const metadata: Metadata = { title: 'Şifremi unuttum', referrer: 'no-referrer' };

export default async function AdminForgotPage() {
  if (await hasAdminSession()) redirect('/admin/profile');
  const smtp = isSmtpConfigured();

  return (
    <main className="a-center">
      <div className="a-auth">
        <p className="a-eyebrow">
          <span className="a-mono">f/2.8</span> Panel
        </p>
        <h1 className="a-h1">Şifremi unuttum</h1>
        {smtp ? (
          <>
            <p className="a-muted">
              Panel hesabınızın e-posta adresini girin; şifrenizi yenilemeniz için 30 dakika geçerli bir bağlantı
              gönderelim.
            </p>
            <ForgotForm />
          </>
        ) : (
          <p className="a-login-notice a-login-notice--warn" role="status">
            {SMTP_MISSING_MESSAGE}
          </p>
        )}
        <p className="a-fine">Sahip hesabının şifresi ortam değişkeniyle (ADMIN_PASSWORD) yönetilir; burada sıfırlanmaz.</p>
        <p className="a-fine">
          <Link className="a-link a-login-link" href="/admin/login">
            Girişe dön
          </Link>
        </p>
      </div>
    </main>
  );
}
