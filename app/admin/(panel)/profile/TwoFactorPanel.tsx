'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition, type FormEvent } from 'react';

import { Button } from '../../_ui/Button';
import { EditorSection } from '../../_ui/EditorLayout';
import { Field } from '../../_ui/Field';
import { formatAbsolute } from '../../_ui/RelativeTime';
import { useToast } from '../../_ui/Toast';
import {
  beginTwoFactorAction,
  confirmTwoFactorAction,
  disableTwoFactorAction,
  regenerateRecoveryCodesAction,
} from './actions';

export interface TwoFactorPanelStatus {
  enabled: boolean;
  recoveryRemaining: number;
  enabledAt?: string;
  disabledByEnv?: boolean;
}

type Step =
  | { kind: 'idle' }
  | { kind: 'setup'; secret: string; uri: string }
  | { kind: 'codes'; codes: string[] }
  | { kind: 'password'; purpose: 'disable' | 'regenerate' };

/** `ABCD EFGH …` so the secret can be typed by hand. */
function groupSecret(secret: string): string {
  return secret.replace(/(.{4})(?=.)/g, '$1 ');
}

/**
 * Own two-factor authentication (TOTP): setup with the base32 secret and an
 * otpauth:// link, confirmation with a code, 8 single-use recovery codes
 * shown once, regenerate / turn off with the current password. Secrets and
 * codes live only in this component's state and are gone after "Kaydettim".
 */
export function TwoFactorPanel({
  status,
  isOwner,
  email,
}: {
  status: TwoFactorPanelStatus;
  isOwner: boolean;
  email?: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [step, setStep] = useState<Step>({ kind: 'idle' });
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const [copied, setCopied] = useState<'secret' | 'codes' | null>(null);

  const reset = () => {
    setStep({ kind: 'idle' });
    setCode('');
    setPassword('');
    setError(null);
  };

  const copy = async (text: string, what: 'secret' | 'codes') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      window.setTimeout(() => setCopied(null), 2500);
    } catch {
      setCopied(null);
    }
  };

  const download = (codes: string[]) => {
    const body = [
      'f/2.8 Panel kurtarma kodları',
      'Her kod bir kez kullanılabilir. Telefonunuza erişemediğinizde doğrulama kodu yerine girin.',
      '',
      ...codes,
      '',
    ].join('\n');
    const url = URL.createObjectURL(new Blob([body], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'f28-panel-kurtarma-kodlari.txt';
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const begin = () => {
    setError(null);
    start(async () => {
      const res = await beginTwoFactorAction();
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setCode('');
      setStep({ kind: 'setup', secret: res.secret, uri: res.uri });
    });
  };

  const confirm = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    start(async () => {
      const res = await confirmTwoFactorAction(code);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setCode('');
      setStep({ kind: 'codes', codes: res.recoveryCodes });
      toast.success('İki adımlı doğrulama açıldı.');
    });
  };

  const submitPassword = (e: FormEvent) => {
    e.preventDefault();
    if (step.kind !== 'password') return;
    const purpose = step.purpose;
    setError(null);
    start(async () => {
      if (purpose === 'disable') {
        const res = await disableTwoFactorAction(password);
        if (!res.ok) {
          setError(res.error);
          return;
        }
        reset();
        toast.success('İki adımlı doğrulama kapatıldı.');
        router.refresh();
        return;
      }
      const res = await regenerateRecoveryCodesAction(password);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setPassword('');
      setStep({ kind: 'codes', codes: res.recoveryCodes });
      toast.success('Yeni kurtarma kodları oluşturuldu.');
    });
  };

  const passwordLabel = isOwner ? 'Sahip şifresi (ADMIN_PASSWORD)' : 'Mevcut şifre';

  return (
    <EditorSection title="İki adımlı doğrulama">
      <div className="a-tfa">
        {isOwner && status.disabledByEnv ? (
          <p className="a-tfa-note a-tfa-note--warn" role="status">
            ADMIN_OWNER_2FA_DISABLE=1 tanımlı: sahip girişi şu an kod sormuyor. Ayarı kaldırınca kod yeniden istenir.
          </p>
        ) : null}

        {step.kind === 'codes' ? (
          <section className="a-tfa-codes" aria-labelledby="a-tfa-codes-title">
            <h3 id="a-tfa-codes-title" className="a-h2">
              Kurtarma kodları
            </h3>
            <p className="a-muted">
              Yalnızca şimdi gösterilir. Güvenli bir yere kaydedin: telefonunuza erişemediğinizde doğrulama kodu yerine
              bunlardan birini girersiniz. Her kod bir kez çalışır.
            </p>
            <ol className="a-tfa-codes__list a-mono" aria-label="Kurtarma kodları">
              {step.codes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ol>
            <div className="a-tfa-actions">
              <Button
                variant="secondary"
                icon={copied === 'codes' ? 'check' : undefined}
                onClick={() => void copy(step.codes.join('\n'), 'codes')}
              >
                {copied === 'codes' ? 'Kopyalandı' : 'Kopyala'}
              </Button>
              <Button variant="secondary" onClick={() => download(step.codes)}>
                Metin dosyası indir
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  reset();
                  router.refresh();
                }}
              >
                Kaydettim
              </Button>
            </div>
            <span className="a-sr" aria-live="polite">
              {copied === 'codes' ? 'Kodlar panoya kopyalandı' : ''}
            </span>
          </section>
        ) : step.kind === 'setup' ? (
          <form className="a-tfa-setup" onSubmit={confirm} noValidate aria-busy={busy || undefined}>
            <ol className="a-tfa-steps">
              <li>
                <p>
                  Telefonunuzda bir doğrulama uygulaması açın (Google Authenticator, Microsoft Authenticator, 1Password,
                  Bitwarden…) ve yeni hesap ekleyin.
                </p>
                <p className="a-tfa-actions">
                  <a className="a-btn a-btn--secondary" href={step.uri}>
                    Uygulamada aç
                  </a>
                  <span className="a-fine">Bu cihazda uygulama yüklüyse bağlantı onu açar.</span>
                </p>
              </li>
              <li>
                <p>Ya da bu anahtarı elle girin (zaman tabanlı, 6 hane, 30 saniye):</p>
                <div className="a-tfa-secret">
                  <code className="a-tfa-secret__value" aria-label="Gizli anahtar">
                    {groupSecret(step.secret)}
                  </code>
                  <Button
                    variant="secondary"
                    icon={copied === 'secret' ? 'check' : undefined}
                    onClick={() => void copy(step.secret, 'secret')}
                  >
                    {copied === 'secret' ? 'Kopyalandı' : 'Anahtarı kopyala'}
                  </Button>
                  <span className="a-sr" aria-live="polite">
                    {copied === 'secret' ? 'Anahtar panoya kopyalandı' : ''}
                  </span>
                </div>
              </li>
              <li>
                <Field
                  label="Uygulamadaki 6 haneli kod"
                  hint="Kurulum 15 dakika içinde doğrulanmalı."
                  error={error ?? undefined}
                  required
                >
                  {({ inputId, describedBy }) => (
                    <input
                      id={inputId}
                      className="a-input a-tfa-otp"
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      pattern="[0-9 ]*"
                      maxLength={7}
                      placeholder="123456"
                      required
                      autoFocus
                      disabled={busy}
                      aria-invalid={error ? true : undefined}
                      aria-describedby={describedBy}
                    />
                  )}
                </Field>
              </li>
            </ol>
            <div className="a-tfa-actions">
              <Button type="submit" variant="primary" disabled={busy || code.replace(/\s/g, '').length !== 6}>
                {busy ? 'Doğrulanıyor…' : 'Doğrula ve aç'}
              </Button>
              <Button variant="ghost" onClick={reset} disabled={busy}>
                Vazgeç
              </Button>
            </div>
          </form>
        ) : step.kind === 'password' ? (
          <form className="a-users-form" onSubmit={submitPassword} noValidate aria-busy={busy || undefined}>
            {email ? <input type="email" name="username" autoComplete="username" value={email} readOnly hidden /> : null}
            <p className="a-muted" style={{ margin: 0 }}>
              {step.purpose === 'disable'
                ? 'İki adımlı doğrulamayı kapatmak için şifrenizi girin. Kurtarma kodları da silinir.'
                : 'Yeni kodlar oluşturulunca eski kurtarma kodlarının hiçbiri çalışmaz.'}
            </p>
            <Field label={passwordLabel} error={error ?? undefined} required>
              {({ inputId, describedBy }) => (
                <input
                  id={inputId}
                  type="password"
                  className="a-input"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  maxLength={256}
                  required
                  autoFocus
                  disabled={busy}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={describedBy}
                />
              )}
            </Field>
            <div className="a-users-formactions">
              <Button type="submit" variant={step.purpose === 'disable' ? 'danger' : 'primary'} disabled={busy || !password}>
                {busy
                  ? 'Kontrol ediliyor…'
                  : step.purpose === 'disable'
                    ? 'İki adımlı doğrulamayı kapat'
                    : 'Yeni kodlar oluştur'}
              </Button>
              <Button variant="ghost" onClick={reset} disabled={busy}>
                Vazgeç
              </Button>
            </div>
          </form>
        ) : status.enabled ? (
          <div>
            <dl className="a-users-meta">
              <dt>Durum</dt>
              <dd>Açık</dd>
              {status.enabledAt ? (
                <>
                  <dt>Açılma</dt>
                  <dd>
                    <time className="a-mono" dateTime={status.enabledAt} suppressHydrationWarning>
                      {formatAbsolute(status.enabledAt)}
                    </time>
                  </dd>
                </>
              ) : null}
              <dt>Kurtarma kodu</dt>
              <dd className={status.recoveryRemaining <= 2 ? 'a-warn' : undefined}>
                <span className="a-mono">{status.recoveryRemaining}</span> kaldı
              </dd>
            </dl>
            <div className="a-users-action a-tfa-row">
              <p className="a-muted">Kodlar biterse ya da kaybolursa yenilerini oluşturun.</p>
              <Button variant="secondary" onClick={() => setStep({ kind: 'password', purpose: 'regenerate' })}>
                Kurtarma kodlarını yenile
              </Button>
            </div>
            <div className="a-users-action">
              <p className="a-muted">Girişte yalnızca şifre istenir.</p>
              <Button variant="secondary" onClick={() => setStep({ kind: 'password', purpose: 'disable' })}>
                Kapat
              </Button>
            </div>
          </div>
        ) : (
          <div className="a-users-action">
            <p className="a-muted">
              {isOwner
                ? 'Sahip girişinde şifreden sonra telefonunuzdaki uygulamanın ürettiği 6 haneli kod da istenir. Telefonu ve kurtarma kodlarını kaybederseniz Vercel’de ADMIN_OWNER_2FA_DISABLE=1 tanımlayarak ya da Sanity’deki admin.owner2fa belgesini silerek kapatabilirsiniz.'
                : 'Girişte şifreden sonra telefonunuzdaki uygulamanın ürettiği 6 haneli kod da istenir. Şifreniz ele geçse bile hesabınız korunur.'}
            </p>
            <Button variant="primary" onClick={begin} disabled={busy}>
              {busy ? 'Hazırlanıyor…' : 'Kurulumu başlat'}
            </Button>
          </div>
        )}

        {error && step.kind === 'idle' ? (
          <p className="a-error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </EditorSection>
  );
}
