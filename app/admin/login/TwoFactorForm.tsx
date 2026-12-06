'use client';

import { useActionState, useState } from 'react';

import { Button } from '../_ui/Button';
import { cancelTwoFactorAction, verifyTwoFactorAction, type LoginState } from './actions';

/** Code step: a 6-digit TOTP code, or (toggle) one of the single-use recovery codes. */
export function TwoFactorForm() {
  const [state, action, pending] = useActionState<LoginState, FormData>(verifyTwoFactorAction, {});
  const [recovery, setRecovery] = useState(false);
  const inputId = recovery ? 'admin-recovery' : 'admin-otp';

  return (
    <div className="a-stack">
      <form action={action} className="a-stack" noValidate>
        <div className="a-field">
          <label className="a-label" htmlFor={inputId}>
            {recovery ? 'Kurtarma kodu' : 'Doğrulama kodu'}
          </label>
          <input
            key={inputId}
            id={inputId}
            name="code"
            type="text"
            className={`a-input${recovery ? '' : ' a-login-otp'}`}
            autoComplete="one-time-code"
            inputMode={recovery ? 'text' : 'numeric'}
            pattern={recovery ? undefined : '[0-9 ]*'}
            spellCheck={false}
            autoCapitalize="none"
            maxLength={recovery ? 20 : 7}
            placeholder={recovery ? 'xxxx-xxxx-xxxx' : '123456'}
            required
            autoFocus
            aria-invalid={state.error ? true : undefined}
            aria-describedby={`${inputId}-hint${state.error ? ' admin-2fa-error' : ''}`}
          />
          <p id={`${inputId}-hint`} className="a-hint">
            {recovery
              ? 'İki adımlı doğrulamayı açarken kaydettiğiniz kodlardan biri. Her kod bir kez çalışır.'
              : 'Kod her 30 saniyede yenilenir.'}
          </p>
        </div>
        {state.error ? (
          <p id="admin-2fa-error" role="alert" className="a-error">
            {state.error}
          </p>
        ) : null}
        <Button type="submit" variant="primary" disabled={pending} block>
          {pending ? 'Kontrol ediliyor…' : 'Doğrula'}
        </Button>
      </form>
      <div className="a-login-alt">
        <button type="button" className="a-link a-login-link" onClick={() => setRecovery((v) => !v)}>
          {recovery ? 'Uygulama kodunu kullan' : 'Kurtarma kodu kullan'}
        </button>
        <form action={cancelTwoFactorAction}>
          <button type="submit" className="a-link a-login-link">
            Farklı hesapla giriş yap
          </button>
        </form>
      </div>
    </div>
  );
}
