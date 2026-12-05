import type { Metadata } from 'next';
import Link from 'next/link';

import { requireCapability } from '@/lib/admin/auth';
import { assignableRoles } from '@/lib/admin/permissions';

import { PageHeader } from '../../../_ui/PageHeader';
import { NewUserForm } from '../NewUserForm';
import '../users.css';

export const metadata: Metadata = { title: 'Yeni kullanıcı' };

export default async function NewUserPage() {
  const user = await requireCapability('users.manage');
  const roles = assignableRoles(user.role);
  return (
    <div className="a-page">
      <p className="a-fine" style={{ margin: '0 0 0.5rem' }}>
        <Link className="a-link" href="/admin/users">
          Kullanıcılar
        </Link>
      </p>
      <PageHeader
        title="Yeni kullanıcı"
        intro={
          user.isOwner
            ? 'Yönetici, editör veya yazar ekleyin.'
            : 'Editör veya yazar ekleyin. Yönetici hesaplarını yalnızca sahip açabilir.'
        }
      />
      <NewUserForm roles={roles} />
    </div>
  );
}
