'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition, type FormEvent } from 'react';

import { USER_FORM } from '@/lib/admin/users.shared';

import { Button } from '../../_ui/Button';
import { ConfirmDialog } from '../../_ui/ConfirmDialog';
import { EditorSection } from '../../_ui/EditorLayout';
import { Field, TextField } from '../../_ui/Field';
import { formatAbsolute } from '../../_ui/RelativeTime';
import { useToast } from '../../_ui/Toast';
import { changePasswordAction, revokeOwnSessionsAction, updateProfileNameAction } from './actions';

const PASSWORD_MIN = 12;

function PasswordField({
  label,
  value,
  onChange,
  autoComplete,
  hint,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete: 'current-password' | 'new-password';
  hint?: string;
  disabled?: boolean;
}) {
  return (
    <Field label={label} hint={hint} required>
      {({ inputId, describedBy }) => (
        <input
          id={inputId}
          type="password"
          className="a-input"
          value={value}
          maxLength={256}
          autoComplete={autoComplete}
          required
          disabled={disabled}
          aria-describedby={describedBy}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </Field>
  );
}

export function ProfileForms({
  name: initialName,
  email,
  lastLoginAt,
  forced,
}: {
  name: string;
  email: string;
  lastLoginAt?: string;
  forced: boolean;
}) {
  const router = useRouter();
  const toast = useToast();

  const [savedName, setSavedName] = useState(initialName);
  const [name, setName] = useState(initialName);
  const [nameError, setNameError] = useState<string | null>(null);
  const [savingName, startName] = useTransition();

  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [pwError, setPwError] = useState<string | null>(null);
  const [savingPw, startPw] = useTransition();

  const [askRevoke, setAskRevoke] = useState(false);
  const [revoking, startRevoke] = useTransition();

  const saveName = (e: FormEvent) => {
    e.preventDefault();
    setNameError(null);
    startName(async () => {
      const res = await updateProfileNameAction(name);
      if (!res.ok) {
        setNameError(res.error);
        return;
      }
      const saved = res.name ?? name.trim();
      setSavedName(saved);
      setName(saved);
      toast.success('Adınız kaydedildi.');
      router.refresh();
    });
  };

  const savePassword = (e: FormEvent) => {
    e.preventDefault();
    if (next.length < PASSWORD_MIN) {
      setPwError('Şifre en az 12 karakter olmalı.');
      return;
    }
    if (next !== confirm) {
      setPwError('Yeni şifreler birbiriyle aynı değil.');
      return;
    }
    setPwError(null);
    startPw(async () => {
      const res = await changePasswordAction({ current, next, confirm });
      if (!res.ok) {
        setPwError(res.error);
        return;
      }
      setCurrent('');
      setNext('');
      setConfirm('');
      toast.success('Şifreniz değiştirildi. Diğer oturumlar kapatıldı.');
      if (forced) router.replace('/admin');
      else router.refresh();
    });
  };

  const revoke = () => {
    startRevoke(async () => {
      const res = await revokeOwnSessionsAction();
      // Success redirects to /admin/login; only failures come back.
      setAskRevoke(false);
      if (res && !res.ok) toast.error(res.error);
    });
  };

  return (
    <div>
      <EditorSection title="Şifre">
        <form className="a-users-form" onSubmit={savePassword} noValidate aria-busy={savingPw || undefined}>
          {/* Lets password managers pair the new password with the account. */}
          <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
          <PasswordField
            label="Mevcut şifre"
            value={current}
            onChange={setCurrent}
            autoComplete="current-password"
            hint={forced ? 'Size verilen geçici şifre.' : undefined}
            disabled={savingPw}
          />
          <PasswordField
            label="Yeni şifre"
            value={next}
            onChange={setNext}
            autoComplete="new-password"
            hint="En az 12 karakter; e-posta adresinizle aynı olamaz."
            disabled={savingPw}
          />
          <PasswordField
            label="Yeni şifre (tekrar)"
            value={confirm}
            onChange={setConfirm}
            autoComplete="new-password"
            disabled={savingPw}
          />
          {pwError ? (
            <p className="a-error" role="alert">
              {pwError}
            </p>
          ) : null}
          <div className="a-users-formactions">
            <Button type="submit" variant="primary" disabled={savingPw || !current || !next || !confirm}>
              {savingPw ? 'Değiştiriliyor…' : 'Şifreyi değiştir'}
            </Button>
          </div>
          <p className="a-hint" style={{ margin: 0 }}>
            Şifre değişince diğer cihazlardaki oturumlar kapanır; bu oturum açık kalır.
          </p>
        </form>
      </EditorSection>

      <EditorSection title="Hesap">
        <form className="a-users-form" onSubmit={saveName} noValidate aria-busy={savingName || undefined}>
          <TextField
            label="Ad"
            required
            value={name}
            maxLength={USER_FORM.nameMax}
            error={nameError ?? undefined}
            disabled={savingName}
            onChange={setName}
          />
          <div className="a-users-formactions">
            <Button type="submit" variant="primary" disabled={savingName || name.trim() === savedName || !name.trim()}>
              {savingName ? 'Kaydediliyor…' : 'Kaydet'}
            </Button>
          </div>
        </form>
        <dl className="a-users-meta">
          <dt>E-posta</dt>
          <dd>{email}</dd>
          <dt>Son giriş</dt>
          <dd>
            {lastLoginAt ? (
              <time className="a-mono" dateTime={lastLoginAt} suppressHydrationWarning>
                {formatAbsolute(lastLoginAt)}
              </time>
            ) : (
              <span className="a-faint">—</span>
            )}
          </dd>
        </dl>
        <p className="a-fine" style={{ margin: 0 }}>
          E-posta adresinizi ve rolünüzü bir yönetici değiştirebilir.
        </p>
      </EditorSection>

      <EditorSection title="Oturumlar">
        <div className="a-users-action">
          <p className="a-muted">Bu cihaz dahil tüm cihazlarda çıkış yapar. Yeniden giriş yapmanız gerekir.</p>
          <Button variant="secondary" icon="logout" onClick={() => setAskRevoke(true)} disabled={revoking}>
            Tüm oturumları kapat
          </Button>
        </div>
      </EditorSection>

      <ConfirmDialog
        open={askRevoke}
        title="Tüm oturumlar kapatılsın mı?"
        confirmLabel="Oturumları kapat"
        tone="primary"
        busy={revoking}
        onCancel={() => setAskRevoke(false)}
        onConfirm={revoke}
      >
        Bu oturum da kapanır ve giriş sayfasına yönlendirilirsiniz.
      </ConfirmDialog>
    </div>
  );
}
