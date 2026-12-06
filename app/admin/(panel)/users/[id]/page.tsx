import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { requireCapability } from '@/lib/admin/auth';
import { assignableRoles, canManageUser } from '@/lib/admin/permissions';
import { getUser } from '@/lib/admin/users';
import type { UserRow } from '@/lib/admin/users.shared';

import { PageHeader } from '../../../_ui/PageHeader';
import { RoleBadge } from '../../../_ui/RoleBadge';
import { LoadError } from '../LoadError';
import { UserEditor, type UserPermissions } from '../UserEditor';
import '../users.css';

export const metadata: Metadata = { title: 'Kullanıcı' };

const ID_RE = /^admin\.user\.[A-Za-z0-9-]{1,64}$/;

export default async function UserPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireCapability('users.manage');
  const { id: rawId } = await params;
  let id = '';
  try {
    id = decodeURIComponent(rawId);
  } catch {
    notFound();
  }
  if (!ID_RE.test(id)) notFound();

  let user: UserRow | null;
  try {
    user = await getUser(id);
  } catch (err) {
    console.error('[admin/users] load failed', err instanceof Error ? err.message : 'unknown');
    return (
      <div className="a-page">
        <PageHeader title="Kullanıcı" />
        <LoadError title="Kullanıcı yüklenemedi." detail="Bağlantıyı kontrol edip tekrar deneyin." />
      </div>
    );
  }
  if (!user) notFound();

  const target = { id: user.id, role: user.role };
  const self = actor.id === user.id;
  const permissions: UserPermissions = {
    self,
    edit: canManageUser(actor, target, 'edit'),
    role: canManageUser(actor, target, 'role'),
    disable: canManageUser(actor, target, 'disable'),
    remove: canManageUser(actor, target, 'delete'),
    password: canManageUser(actor, target, 'password') && !self,
    sessions: canManageUser(actor, target, 'sessions') && !self,
    twoFactor: canManageUser(actor, target, '2fa') && !self,
  };

  return (
    <div className="a-page">
      <p className="a-fine" style={{ margin: '0 0 0.5rem' }}>
        <Link className="a-link" href="/admin/users">
          Kullanıcılar
        </Link>
      </p>
      <PageHeader title={user.name} intro={<RoleBadge role={user.role} />} />
      <UserEditor user={user} roles={assignableRoles(actor.role)} permissions={permissions} />
    </div>
  );
}
