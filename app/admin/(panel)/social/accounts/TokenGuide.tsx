'use client';

import { useState } from 'react';

import { ButtonLink } from '../../../_ui/Button';

interface Step {
  title: string;
  body: React.ReactNode;
  link?: { href: string; label: string };
}

const STEPS: Step[] = [
  {
    title: 'Instagram hesabını profesyonel hesaba çevirin',
    body: (
      <>
        Telefonda Instagram → profil → ☰ → <b>Hesap türü ve araçlar</b> → <b>Profesyonel hesaba geç</b> → İşletme ya da
        İçerik üreticisi. Hesap zaten profesyonelse bu adımı geçin. Kişisel hesaplar API ile paylaşım yapamaz.
      </>
    ),
  },
  {
    title: 'Meta Developers’ta bir uygulama oluşturun',
    body: (
      <>
        Facebook hesabınızla giriş yapın, <b>Uygulama oluştur</b> deyin. Kullanım durumu olarak{' '}
        <b>Instagram’da mesajları ve içeriği yönet</b> (Manage messaging &amp; content on Instagram) seçin. Uygulama bir kez
        oluşturulur; ikinci hesap için de aynı uygulamayı kullanın.
      </>
    ),
    link: { href: 'https://developers.facebook.com/apps/', label: 'Meta Developers’ı aç' },
  },
  {
    title: 'Instagram API kurulum ekranını açın',
    body: (
      <>
        Uygulamanın panelinde <b>Kullanım durumları</b> → Instagram API → <b>Özelleştir</b> →{' '}
        <b>API setup with Instagram login</b> (Instagram girişiyle API kurulumu). İzinlerde{' '}
        <code>instagram_business_basic</code> ve <code>instagram_business_content_publish</code> ekli olmalı.
      </>
    ),
  },
  {
    title: 'Hesabı uygulamaya ekleyin',
    body: (
      <>
        <b>Generate access tokens</b> bölümünde <b>Add account</b> deyin ve paylaşım yapılacak Instagram hesabıyla giriş
        yapıp izinleri onaylayın. “Hesabın uygulamada rolü yok” gibi bir hata görürseniz: <b>Uygulama rolleri</b> →{' '}
        <b>Roller</b> → <b>Kişi ekle</b> → <b>Instagram Test Kullanıcısı</b> olarak hesabı ekleyin; ardından Instagram’da
        Ayarlar → <b>Web siteleri ve uygulamalar</b> → <b>Test kullanıcısı davetleri</b> altından daveti kabul edip tekrar
        deneyin.
      </>
    ),
  },
  {
    title: 'Anahtarı kopyalayın',
    body: (
      <>
        Eklenen hesabın yanındaki <b>Generate token</b> düğmesine basın, açılan pencerede anahtarı (genelde{' '}
        <code>IGAA…</code> ile başlar) kopyalayın. Bu anahtar 60 gün geçerlidir; panel onu kendisi yeniler. Anahtarı kimseyle
        paylaşmayın, e-postaya ya da sohbete yapıştırmayın.
      </>
    ),
  },
  {
    title: 'Aşağıya yapıştırıp “Hesabı bağla” deyin',
    body: <>Panel anahtarı Instagram’a sorar; doğruysa hesap adıyla listeye eklenir. İkinci hesap için 4–6. adımları tekrarlayın.</>,
  },
];

/** Step-by-step instructions for getting an Instagram token, with a tick per step. */
export function TokenGuide({ defaultOpen }: { defaultOpen: boolean }) {
  const [done, setDone] = useState<boolean[]>(() => STEPS.map(() => false));
  const count = done.filter(Boolean).length;
  return (
    <details className="soc-guide" open={defaultOpen}>
      <summary className="soc-guide__summary">
        Anahtar nereden alınır? <span className="a-mono a-muted">{count}/{STEPS.length}</span>
      </summary>
      <ol className="soc-guide__steps">
        {STEPS.map((step, i) => (
          <li key={step.title} className={`soc-guide__step ${done[i] ? 'is-done' : ''}`}>
            <span className="soc-guide__n a-mono">{String(i + 1).padStart(2, '0')}</span>
            <div className="soc-guide__body">
              <strong>{step.title}</strong>
              <p className="a-muted">{step.body}</p>
              <div className="soc-row">
                {step.link ? (
                  <ButtonLink href={step.link.href} variant="secondary" external>
                    {step.link.label} ↗
                  </ButtonLink>
                ) : null}
                <label className="soc-guide__check">
                  <input
                    type="checkbox"
                    checked={done[i]}
                    onChange={(e) => setDone((d) => d.map((v, j) => (j === i ? e.target.checked : v)))}
                  />
                  Tamam
                </label>
              </div>
            </div>
          </li>
        ))}
      </ol>
      <p className="a-hint">
        Ayrıntılı resmi kılavuz:{' '}
        <a
          className="a-link"
          href="https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/"
          target="_blank"
          rel="noreferrer"
        >
          Instagram API with Instagram Login ↗
        </a>
      </p>
    </details>
  );
}
