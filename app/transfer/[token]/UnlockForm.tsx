'use client';

import { useActionState } from 'react';

import { EditorialButton } from '@/components/EditorialButton';

import { unlockTransferAction, type UnlockState } from '../actions';

export function UnlockForm({
  token,
  copy,
}: {
  token: string;
  copy: { password: string; open: string; checking: string; wrong: string; limited: string };
}) {
  const [state, action, pending] = useActionState<UnlockState, FormData>(unlockTransferAction.bind(null, token), {});
  const error = state.error ? copy[state.error] : '';
  return (
    <form action={action} className="tx-unlock">
      <div className="contact-field">
        <label className="contact-label" htmlFor="tx-unlock">
          {copy.password}
        </label>
        <input
          id="tx-unlock"
          name="password"
          type="password"
          required
          autoComplete="off"
          className="contact-input"
          aria-invalid={error ? true : undefined}
          aria-describedby="tx-unlock-error"
        />
        <p id="tx-unlock-error" className="contact-field-error" role="alert">
          {error}
        </p>
      </div>
      <EditorialButton type="submit" variant="primary" className="tx-submit" disabled={pending} aria-busy={pending}>
        {pending ? copy.checking : copy.open}
      </EditorialButton>
    </form>
  );
}
