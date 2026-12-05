'use client';

import { useActionState } from 'react';

import { Button } from '../_ui/Button';
import { loginAction, type LoginState } from './actions';

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(loginAction, {});
  return (
    <form action={action} className="a-stack" noValidate>
      <input type="hidden" name="next" value={next} />
      <div className="a-field">
        <label className="a-label" htmlFor="admin-password">
          Şifre
        </label>
        <input
          id="admin-password"
          name="password"
          type="password"
          className="a-input"
          autoComplete="current-password"
          required
          autoFocus
          aria-invalid={state.error ? true : undefined}
          aria-describedby={state.error ? 'admin-login-error' : undefined}
        />
      </div>
      {state.error ? (
        <p id="admin-login-error" role="alert" className="a-error">
          {state.error}
        </p>
      ) : null}
      <Button type="submit" variant="primary" disabled={pending} block>
        {pending ? 'Kontrol ediliyor…' : 'Giriş yap'}
      </Button>
    </form>
  );
}
