import type { Metadata } from 'next';

import { requireAdmin } from '@/lib/admin/auth';
import { getUser } from '@/lib/admin/users';
import type { UserRow } from '@/lib/admin/users.shared';

import { EditorSection } from '../../_ui/EditorLayout';
import { PageHeader } from '../../_ui/PageHeader';
import { RoleBadge } from '../../_ui/RoleBadge';
import { LoadError } from '../users/LoadError';
import { ProfileForms } from './ProfileForms';
import '../users/users.css';

export const metadata: Metadata = { title: 'Profil' };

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
    </div>
  );
}
