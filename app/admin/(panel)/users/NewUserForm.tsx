'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition, type FormEvent } from 'react';

import type { AdminUserRole } from '@/lib/admin/permissions';
import { sanitizeUserInput, type UserInput } from '@/lib/admin/users.shared';

import { Button, ButtonLink } from '../../_ui/Button';
import { createUserAction } from './actions';
import { TempPasswordPanel } from './TempPasswordPanel';
import { UserFields } from './UserFields';

export function NewUserForm({ roles }: { roles: AdminUserRole[] }) {
  const router = useRouter();
  const [value, setValue] = useState<UserInput>({ name: '', email: '', role: roles.includes('editor') ? 'editor' : roles[0] });
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ id: string; name: string; password: string } | null>(null);
  const [pending, start] = useTransition();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const clean = sanitizeUserInput(value);
    if (typeof clean === 'string') {
      setError(clean);
      return;
    }
    setError(null);
    start(async () => {
      const res = await createUserAction(clean);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setCreated({ id: res.id, name: clean.name, password: res.tempPassword });
      router.refresh();
    });
  };

  if (created) {
    return (
      <TempPasswordPanel password={created.password} name={created.name}>
        <ButtonLink href="/admin/users" variant="primary">
          Kullanıcılar’a dön
        </ButtonLink>
        <ButtonLink href={`/admin/users/${encodeURIComponent(created.id)}`} variant="ghost">
          Kullanıcıyı aç
        </ButtonLink>
      </TempPasswordPanel>
    );
  }

  return (
    <form className="a-users-form" onSubmit={submit} noValidate aria-busy={pending || undefined}>
      <UserFields value={value} onChange={setValue} roles={roles} disabled={pending} />
      {error ? (
        <p className="a-error" role="alert">
          {error}
        </p>
      ) : null}
      <p className="a-hint" style={{ margin: 0 }}>
        E-posta gönderilmez. Kaydettikten sonra geçici şifre bir kez gösterilir.
      </p>
      <div className="a-users-formactions">
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? 'Oluşturuluyor…' : 'Kullanıcı oluştur'}
        </Button>
        <ButtonLink href="/admin/users" variant="ghost">
          Vazgeç
        </ButtonLink>
      </div>
    </form>
  );
}
