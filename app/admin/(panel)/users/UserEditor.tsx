'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition, type FormEvent } from 'react';

import type { AdminUserRole } from '@/lib/admin/permissions';
import { sanitizeUserInput, userState, USER_STATE_LABELS, type UserInput, type UserRow } from '@/lib/admin/users.shared';

import { Button } from '../../_ui/Button';
import { ConfirmDialog } from '../../_ui/ConfirmDialog';
import { EditorSection } from '../../_ui/EditorLayout';
import { formatAbsolute } from '../../_ui/RelativeTime';
import { useToast } from '../../_ui/Toast';
import {
  deleteUserAction,
  resetUserPasswordAction,
  resetUserTwoFactorAction,
  revokeUserSessionsAction,
  setUserDisabledAction,
  unlockUserAction,
  updateUserAction,
} from './actions';
import { TempPasswordPanel } from './TempPasswordPanel';
import { UserFields } from './UserFields';

export interface UserPermissions {
  self: boolean;
  edit: boolean;
  role: boolean;
  disable: boolean;
  remove: boolean;
  password: boolean;
  sessions: boolean;
  /** May remove this user's two-factor authentication (canManageUser '2fa', never self). */
  twoFactor: boolean;
}

type Confirm = 'reset' | 'sessions' | 'twoFactor' | 'disable' | 'delete' | null;

const CONFIRM_COPY: Record<Exclude<Confirm, null>, { title: string; body: string; label: string }> = {
  reset: {
    title: 'Şifre sıfırlansın mı?',
    body: 'Yeni bir geçici şifre oluşturulur, eski şifre çalışmaz ve kullanıcının tüm oturumları kapanır.',
    label: 'Şifreyi sıfırla',
  },
  sessions: {
    title: 'Oturumlar kapatılsın mı?',
    body: 'Kullanıcı tüm cihazlarda çıkış yapar ve yeniden giriş yapması gerekir.',
    label: 'Oturumları kapat',
  },
  twoFactor: {
    title: 'İki adımlı doğrulama sıfırlansın mı?',
    body: 'Kullanıcının doğrulama uygulaması ve kurtarma kodları silinir, tüm oturumları kapanır. Bir sonraki girişte yalnızca şifre istenir; kullanıcı Profil sayfasından yeniden açabilir.',
    label: 'Sıfırla',
  },
  disable: {
    title: 'Kullanıcı devre dışı bırakılsın mı?',
    body: 'Kullanıcı giriş yapamaz ve açık oturumları hemen kapanır. Daha sonra yeniden etkinleştirebilirsiniz.',
    label: 'Devre dışı bırak',
  },
  delete: {
    title: 'Kullanıcı silinsin mi?',
    body: 'Kullanıcı kalıcı olarak silinir. Bu işlem geri alınamaz.',
    label: 'Kalıcı sil',
  },
};

function MonoDate({ iso, empty }: { iso?: string; empty: string }) {
  if (!iso) return <span className="a-faint">{empty}</span>;
  return (
    <time className="a-mono" dateTime={iso} suppressHydrationWarning>
      {formatAbsolute(iso)}
    </time>
  );
}

export function UserEditor({
  user,
  roles,
  permissions,
}: {
  user: UserRow;
  roles: AdminUserRole[];
  permissions: UserPermissions;
}) {
  const router = useRouter();
  const toast = useToast();
  const [saved, setSaved] = useState<UserInput>({ name: user.name, email: user.email, role: user.role });
  const [value, setValue] = useState<UserInput>(saved);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [temp, setTemp] = useState<string | null>(null);
  const [saving, startSave] = useTransition();
  const [busy, startBusy] = useTransition();

  const dirty = value.name !== saved.name || value.email !== saved.email || value.role !== saved.role;
  const state = userState(user);

  const save = (e: FormEvent) => {
    e.preventDefault();
    const clean = sanitizeUserInput(value);
    if (typeof clean === 'string') {
      setError(clean);
      return;
    }
    setError(null);
    startSave(async () => {
      const res = await updateUserAction(user.id, clean);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      const next = { name: res.user.name, email: res.user.email, role: res.user.role };
      setSaved(next);
      setValue(next);
      toast.success('Kaydedildi.');
      router.refresh();
    });
  };

  const run = (kind: Exclude<Confirm, null> | 'enable' | 'unlock') => {
    startBusy(async () => {
      if (kind === 'reset') {
        const res = await resetUserPasswordAction(user.id);
        setConfirm(null);
        if (!res.ok) return toast.error(res.error);
        setTemp(res.tempPassword);
        router.refresh();
        return;
      }
      if (kind === 'delete') {
        const res = await deleteUserAction(user.id);
        if (!res.ok) {
          setConfirm(null);
          return toast.error(res.error);
        }
        toast.success(`${user.name} silindi.`);
        router.push('/admin/users');
        return;
      }
      const res =
        kind === 'sessions'
          ? await revokeUserSessionsAction(user.id)
          : kind === 'twoFactor'
            ? await resetUserTwoFactorAction(user.id)
            : kind === 'unlock'
            ? await unlockUserAction(user.id)
              : await setUserDisabledAction(user.id, kind === 'disable');
      setConfirm(null);
      if (!res.ok) return toast.error(res.error);
      toast.success(
        kind === 'sessions'
          ? 'Tüm oturumlar kapatıldı.'
          : kind === 'twoFactor'
            ? 'İki adımlı doğrulama sıfırlandı.'
            : kind === 'unlock'
              ? 'Kilit açıldı.'
              : kind === 'disable'
                ? 'Kullanıcı devre dışı bırakıldı.'
                : 'Kullanıcı etkinleştirildi.',
      );
      router.refresh();
    });
  };

  const roleLocked = permissions.self
    ? 'Kendi rolünüzü değiştiremezsiniz.'
    : !permissions.role
      ? 'Bu kullanıcının rolünü değiştirme yetkiniz yok.'
      : undefined;

  return (
    <div>
      {temp ? (
        <TempPasswordPanel password={temp} name={user.name}>
          <Button variant="ghost" onClick={() => setTemp(null)}>
            Kapat
          </Button>
        </TempPasswordPanel>
      ) : null}

      <EditorSection title="Hesap bilgileri">
        {!permissions.edit ? (
          <p className="a-users-banner">Bu kullanıcıyı yalnızca sahip düzenleyebilir.</p>
        ) : null}
        <form className="a-users-form" onSubmit={save} noValidate aria-busy={saving || undefined}>
          <UserFields
            value={value}
            onChange={setValue}
            roles={roles}
            disabled={!permissions.edit || saving}
            roleLocked={roleLocked}
          />
          {error ? (
            <p className="a-error" role="alert">
              {error}
            </p>
          ) : null}
          {permissions.edit ? (
            <div className="a-users-formactions">
              <Button type="submit" variant="primary" disabled={!dirty || saving}>
                {saving ? 'Kaydediliyor…' : 'Kaydet'}
              </Button>
              {dirty ? (
                <Button variant="ghost" onClick={() => setValue(saved)} disabled={saving}>
                  Değişiklikleri geri al
                </Button>
              ) : null}
            </div>
          ) : null}
        </form>
        <dl className="a-users-meta">
          <dt>Durum</dt>
          <dd>{USER_STATE_LABELS[state]}</dd>
          <dt>Son giriş</dt>
          <dd>
            <MonoDate iso={user.lastLoginAt} empty="Hiç giriş yapmadı" />
          </dd>
          <dt>Oluşturulma</dt>
          <dd>
            <MonoDate iso={user.createdAt || undefined} empty="Bilinmiyor" />
          </dd>
        </dl>
      </EditorSection>

      <EditorSection title="Güvenlik">
        {permissions.self ? (
          <p className="a-muted" style={{ margin: 0 }}>
            Kendi şifreniz ve oturumlarınız için{' '}
            <Link className="a-link" href="/admin/profile">
              Profil
            </Link>{' '}
            sayfasını kullanın.
          </p>
        ) : (
          <div>
            <div className="a-users-action">
              <p className="a-muted">Yeni bir geçici şifre oluşturur; kullanıcı ilk girişte değiştirir.</p>
              <Button variant="secondary" onClick={() => setConfirm('reset')} disabled={!permissions.password || busy}>
                Şifreyi sıfırla
              </Button>
            </div>
            <div className="a-users-action">
              <p className="a-muted">Kullanıcıyı tüm cihazlarda çıkış yaptırır.</p>
              <Button variant="secondary" onClick={() => setConfirm('sessions')} disabled={!permissions.sessions || busy}>
                Oturumları kapat
              </Button>
            </div>
            <div className="a-users-action">
              <p className="a-muted">
                {user.twoFactor
                  ? 'İki adımlı doğrulama açık. Telefonunu kaybeden kullanıcı için sıfırlayın.'
                  : 'İki adımlı doğrulama kapalı. Kullanıcı Profil sayfasından açabilir.'}
              </p>
              {user.twoFactor ? (
                <Button variant="secondary" onClick={() => setConfirm('twoFactor')} disabled={!permissions.twoFactor || busy}>
                  İki adımlı doğrulamayı sıfırla
                </Button>
              ) : null}
            </div>
            {user.locked ? (
              <div className="a-users-action">
                <p className="a-warn">Hatalı girişler nedeniyle hesap geçici olarak kilitli.</p>
                <Button variant="secondary" onClick={() => run('unlock')} disabled={!permissions.password || busy}>
                  Kilidi aç
                </Button>
              </div>
            ) : null}
          </div>
        )}
      </EditorSection>

      {!permissions.self ? (
        <EditorSection title="Hesap">
          <div className="a-users-action">
            <p className="a-muted">
              {user.disabled
                ? 'Hesap devre dışı: kullanıcı giriş yapamaz.'
                : 'Devre dışı bırakılan kullanıcı giriş yapamaz; verileri ve kayıtları kalır.'}
            </p>
            {user.disabled ? (
              <Button variant="secondary" onClick={() => run('enable')} disabled={!permissions.disable || busy}>
                Etkinleştir
              </Button>
            ) : (
              <Button variant="secondary" onClick={() => setConfirm('disable')} disabled={!permissions.disable || busy}>
                Devre dışı bırak
              </Button>
            )}
          </div>
        </EditorSection>
      ) : null}

      {!permissions.self && permissions.remove ? (
        <div className="a-users-danger">
          <EditorSection title="Tehlikeli bölge">
            <div className="a-users-action">
              <p className="a-muted">Hesap ve giriş bilgileri kalıcı olarak silinir. Etkinlik kayıtları kalır.</p>
              <Button variant="danger" onClick={() => setConfirm('delete')} disabled={busy}>
                Kalıcı sil
              </Button>
            </div>
          </EditorSection>
        </div>
      ) : null}

      <ConfirmDialog
        open={confirm !== null}
        title={confirm ? CONFIRM_COPY[confirm].title : ''}
        confirmLabel={confirm ? CONFIRM_COPY[confirm].label : 'Onayla'}
        tone={confirm === 'sessions' ? 'primary' : 'danger'}
        busy={busy}
        onCancel={() => setConfirm(null)}
        onConfirm={() => confirm && run(confirm)}
      >
        {confirm ? CONFIRM_COPY[confirm].body : null}
      </ConfirmDialog>
    </div>
  );
}
