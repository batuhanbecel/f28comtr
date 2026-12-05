'use client';

import { useState, type ReactNode } from 'react';

import { Button } from '../../_ui/Button';

/**
 * One-time temporary password. Lives only in client state: it is never put
 * in the URL, storage or a log, and is gone once the panel is dismissed.
 */
export function TempPasswordPanel({
  password,
  name,
  children,
}: {
  password: string;
  name?: string;
  children?: ReactNode;
}) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section className="a-users-temp" aria-labelledby="a-users-temp-title">
      <h2 id="a-users-temp-title" className="a-h2">
        {name ? `${name} için geçici şifre` : 'Geçici şifre'}
      </h2>
      <p className="a-muted" style={{ margin: 0 }}>
        Geçici şifre — yalnızca şimdi gösterilir. Kullanıcıya güvenli bir kanaldan iletin; ilk girişte değiştirmesi
        istenecek.
      </p>
      <div className="a-users-temp__value">
        <code className="a-users-temp__code" aria-label="Geçici şifre">
          {password}
        </code>
        <Button variant="secondary" icon={copied ? 'check' : undefined} onClick={() => void copy()}>
          {copied ? 'Kopyalandı' : 'Kopyala'}
        </Button>
        <span className="a-sr" aria-live="polite">
          {copied ? 'Şifre panoya kopyalandı' : ''}
        </span>
      </div>
      {children ? <div className="a-users-temp__actions">{children}</div> : null}
    </section>
  );
}
