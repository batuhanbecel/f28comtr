import Link from 'next/link';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { hasAdminSession } from '@/lib/admin/auth';
import { safeAdminNext } from '@/lib/admin/session';

import { LoginForm } from './LoginForm';

export const metadata: Metadata = { title: 'Giriş' };

export default async function AdminLoginPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const { next: rawNext } = await searchParams;
  const next = safeAdminNext(typeof rawNext === 'string' ? rawNext : null);
  if (await hasAdminSession()) redirect(next);

  return (
    <main className="a-center">
      <div className="a-auth">
        <p className="a-eyebrow">
          <span className="a-mono">f/2.8</span> Panel
        </p>
        <h1 className="a-h1">Giriş</h1>
        <p className="a-muted">İçerik paneline erişmek için e-posta adresinizi ve şifrenizi girin.</p>
        <LoginForm next={next} />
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
