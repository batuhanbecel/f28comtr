import type { Metadata } from 'next';

import { requireAdmin, type AdminUser } from '@/lib/admin/auth';
import { getTwoFactorStatus, type TwoFactorStatus } from '@/lib/admin/twoFactor';
import { getUser } from '@/lib/admin/users';
import type { UserRow } from '@/lib/admin/users.shared';

import { EditorSection } from '../../_ui/EditorLayout';
import { PageHeader } from '../../_ui/PageHeader';
import { RoleBadge } from '../../_ui/RoleBadge';
import { LoadError } from '../users/LoadError';
import { ProfileForms } from './ProfileForms';
import { TwoFactorPanel } from './TwoFactorPanel';
import '../users/users.css';
import './profile.css';

export const metadata: Metadata = { title: 'Profil' };

/** Own 2FA status, or null when it cannot be read (the section then shows a load error). */
async function loadTwoFactor(user: AdminUser): Promise<TwoFactorStatus | null> {
  try {
    return await getTwoFactorStatus(user);
  } catch (err) {
    console.error('[admin/profile] 2fa status failed', err instanceof Error ? err.message : 'unknown');
    return null;
  }
}

function TwoFactorSection({ status, user }: { status: TwoFactorStatus | null; user: AdminUser }) {
  if (!status) {
    return <LoadError title="İki adımlı doğrulama durumu yüklenemedi." detail="Bağlantıyı kontrol edip tekrar deneyin." />;
  }
  return <TwoFactorPanel status={status} isOwner={user.isOwner} email={user.email ?? undefined} />;
}

export default async function ProfilePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireAdmin();
  const sp = await searchParams;
  const forced = sp.zorunlu === '1' || user.mustChangePassword;

  if (user.isOwner) {
    return (
      <div className="a-page">
        <PageHeader title="Profil" intro={<RoleBadge role="owner" />} />
        <EditorSection title={user.name}>
          <p className="a-muted" style={{ margin: 0, maxWidth: '40rem' }}>
            Sahip hesabı ortam değişkeniyle (ADMIN_PASSWORD) yönetilir; şifreyi Vercel’de değiştirmek tüm sahip
            oturumlarını kapatır.
          </p>
          <p className="a-fine" style={{ margin: 0 }}>
            Görünen ad ADMIN_OWNER_NAME ortam değişkeninden gelir.
          </p>
        </EditorSection>
        <TwoFactorSection status={await loadTwoFactor(user)} user={user} />
      </div>
    );
  }

  let row: UserRow | null = null;
  let failed = false;
  try {
    row = await getUser(user.id);
  } catch (err) {
    failed = true;
    console.error('[admin/profile] load failed', err instanceof Error ? err.message : 'unknown');
  }

  return (
    <div className="a-page">
      <PageHeader title="Profil" intro={<RoleBadge role={user.role} />} />
      {forced ? (
        <p className="a-users-banner" role="status">
          Devam etmek için geçici şifrenizi değiştirin.
        </p>
      ) : null}
      {failed || !row ? (
        <LoadError title="Profil yüklenemedi." detail="Bağlantıyı kontrol edip tekrar deneyin." />
      ) : (
        <ProfileForms name={row.name} email={row.email} lastLoginAt={row.lastLoginAt} forced={forced} />
      )}
      {/* A temporary password must be changed first (the 2FA actions refuse until then). */}
      {!forced && row ? <TwoFactorSection status={await loadTwoFactor(user)} user={user} /> : null}
    </div>
  );
}
