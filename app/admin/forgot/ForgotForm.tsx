'use client';

import { useActionState } from 'react';

import { Button } from '../_ui/Button';
import { requestResetAction, type ForgotState } from './actions';

export function ForgotForm() {
  const [state, action, pending] = useActionState<ForgotState, FormData>(requestResetAction, {});

  if (state.message) {
    return (
      <p className="a-login-notice" role="status">
        {state.message}
      </p>
    );
  }

  return (
    <form action={action} className="a-stack" noValidate>
      <div className="a-field">
        <label className="a-label" htmlFor="admin-forgot-email">
          E-posta
        </label>
        <input
          id="admin-forgot-email"
          name="email"
          type="email"
          className="a-input"
          autoComplete="username"
          inputMode="email"
          spellCheck={false}
          maxLength={254}
          required
          autoFocus
          aria-invalid={state.error ? true : undefined}
          aria-describedby={state.error ? 'admin-forgot-error' : undefined}
        />
      </div>
      {state.error ? (
        <p id="admin-forgot-error" role="alert" className="a-error">
          {state.error}
        </p>
      ) : null}
      <Button type="submit" variant="primary" disabled={pending} block>
        {pending ? 'Gönderiliyor…' : 'Sıfırlama bağlantısı gönder'}
      </Button>
    </form>
  );
}
