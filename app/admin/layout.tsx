import Link from 'next/link';
import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';

import { ADMIN_THEME_COOKIE, isAdminConfigured } from '@/lib/admin/session';

import './admin.css';

export const metadata: Metadata = {
  title: { default: 'f/2.8 Panel', template: '%s · f/2.8 Panel' },
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
};

export const viewport: Viewport = { themeColor: '#0a0a0a' };

/**
 * Root of the custom panel. The public SiteHeader / SiteChrome already hide
 * themselves under /admin (same as /studio), so this only scopes the admin
 * design system and fails closed when the panel is not configured.
 */
export default async function AdminRootLayout({ children }: { children: React.ReactNode }) {
  const theme = (await cookies()).get(ADMIN_THEME_COOKIE)?.value === 'light' ? 'light' : 'dark';

  if (!isAdminConfigured()) {
    return (
      <div className="admin" data-admin-theme={theme}>
        <main className="a-center">
          <div className="a-auth">
            <p className="a-eyebrow">f/2.8 Panel</p>
            <h1 className="a-h1">Panel yapılandırılmamış</h1>
            <p className="a-muted">
              Sunucuda en az 16 karakterlik <code>ADMIN_PASSWORD</code> ve en az 32 karakterlik <code>ADMIN_SESSION_SECRET</code> tanımlanana
              kadar panel kapalıdır. İçerikleri şimdilik <Link className="a-link" href="/studio">Studio</Link>&apos;dan
              düzenleyebilirsiniz.
            </p>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="admin" data-admin-theme={theme}>
      {children}
    </div>
  );
}
