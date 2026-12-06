'use client';

import Link from 'next/link';
import { useActionState } from 'react';

import { Button } from '../_ui/Button';
import { resetPasswordAction, type ResetState } from './actions';

export function ResetForm({ token, email }: { token: string; email: string }) {
  const [state, action, pending] = useActionState<ResetState, FormData>(resetPasswordAction, {});

  if (state.invalid) {
    return (
      <div className="a-stack">
        <p className="a-login-notice a-login-notice--warn" role="alert">
          {state.error}
        </p>
        <p className="a-fine">
          <Link className="a-link a-login-link" href="/admin/forgot">
            Yeni bağlantı iste
          </Link>
        </p>
      </div>
    );
  }

  return (
    <form action={action} className="a-stack" noValidate>
      <input type="hidden" name="token" value={token} />
      {/* Lets password managers pair the new password with the account. */}
      <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
      <div className="a-field">
        <label className="a-label" htmlFor="admin-reset-password">
          Yeni şifre
        </label>
        <input
          id="admin-reset-password"
          name="password"
          type="password"
          className="a-input"
          autoComplete="new-password"
          minLength={12}
          maxLength={256}
          required
          autoFocus
          aria-describedby={`admin-reset-hint${state.error ? ' admin-reset-error' : ''}`}
        />
        <p id="admin-reset-hint" className="a-hint">
          En az 12 karakter; e-posta adresinizle aynı olamaz.
        </p>
      </div>
      <div className="a-field">
        <label className="a-label" htmlFor="admin-reset-confirm">
          Yeni şifre (tekrar)
        </label>
        <input
          id="admin-reset-confirm"
          name="confirm"
          type="password"
          className="a-input"
          autoComplete="new-password"
          maxLength={256}
          required
          aria-invalid={state.error ? true : undefined}
        />
      </div>
      {state.error ? (
        <p id="admin-reset-error" role="alert" className="a-error">
          {state.error}
        </p>
      ) : null}
      <Button type="submit" variant="primary" disabled={pending} block>
        {pending ? 'Kaydediliyor…' : 'Şifreyi değiştir'}
      </Button>
      <p className="a-hint">Şifre değişince tüm oturumlar kapanır ve bu bağlantı bir daha çalışmaz.</p>
    </form>
  );
}
