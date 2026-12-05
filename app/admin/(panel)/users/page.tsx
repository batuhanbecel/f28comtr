import type { Metadata } from 'next';
import { Suspense } from 'react';

import { ownerDisplayName, requireCapability } from '@/lib/admin/auth';
import { listUsers } from '@/lib/admin/users';
import type { UserRow } from '@/lib/admin/users.shared';

import { ButtonLink } from '../../_ui/Button';
import { EmptyState } from '../../_ui/EmptyState';
import { PageHeader } from '../../_ui/PageHeader';
import { LoadError } from './LoadError';
import { UsersList } from './UsersList';
import { UsersSkeleton } from './UsersSkeleton';
import './users.css';

export const metadata: Metadata = { title: 'Kullanıcılar' };

export default async function UsersPage() {
  await requireCapability('users.manage');

  let users: UserRow[] | null = null;
  try {
    users = await listUsers();
  } catch (err) {
    console.error('[admin/users] list failed', err instanceof Error ? err.message : 'unknown');
  }

  return (
    <div className="a-page">
      <PageHeader
        index="15"
        title="Kullanıcılar"
        intro="Panel hesapları ve rolleri. Yeni kullanıcılar geçici bir şifreyle başlar ve ilk girişte değiştirir."
        actions={
          <ButtonLink href="/admin/users/new" icon="plus" variant="primary">
            Yeni kullanıcı
          </ButtonLink>
        }
      />
      {users === null ? (
        <LoadError title="Kullanıcılar yüklenemedi." detail="Bağlantıyı kontrol edip tekrar deneyin." />
      ) : (
        <>
          <Suspense fallback={<UsersSkeleton />}>
            <UsersList users={users} ownerName={ownerDisplayName()} />
          </Suspense>
          {users.length === 0 ? (
            <EmptyState
              title="Henüz kullanıcı yok — ekibinizi ekleyin."
              action={
                <ButtonLink href="/admin/users/new" icon="plus" variant="primary">
                  Yeni kullanıcı
                </ButtonLink>
              }
            >
              Editör ve yazar hesapları açarak içerik işini paylaşın; şu an yalnızca sahip hesabı var.
            </EmptyState>
          ) : null}
        </>
      )}
    </div>
  );
}
