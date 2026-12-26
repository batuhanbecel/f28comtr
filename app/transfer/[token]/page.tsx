import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { Fragment } from 'react';

import { getServerLang } from '@/lib/serverLang';
import { formatBytes, isForever } from '@/lib/transfer/shared';
import { isUnlocked, resolveTransfer, unlockCookieName } from '@/lib/transfer/store';

import { TransferShell } from '../TransferShell';
import { DownloadAll } from './DownloadAll';
import { DownloadPreview } from './DownloadPreview';
import { UnlockForm } from './UnlockForm';

export const dynamic = 'force-dynamic';

const COPY = {
  tr: {
    meta: 'Size dosya gönderildi',
    other: 'English',
    otherLang: 'en',
    from: (name: string) => `${name} size dosya gönderdi`,
    files: (n: number) => `${n} dosya`,
    until: (d: string) => `Son gün ${d}`,
    all: 'Tümünü indir',
    one: 'İndir',
    download: (name: string) => `${name} dosyasını indir`,
    started: 'İndirme başladı. Tarayıcı sorarsa birden fazla dosyaya izin verin.',
    goneTitle: 'Bu bağlantı artık açık değil',
    gone: 'Transferin süresi dolmuş, silinmiş ya da adres eksik kopyalanmış olabilir. Gönderenden yeni bir bağlantı isteyin.',
    lockedTitle: 'Dosyalar şifreli',
    locked: 'Şifreyi size bağlantıyı gönderen kişiden alabilirsiniz.',
    password: 'Şifre',
    open: 'Dosyaları göster',
    checking: 'Kontrol ediliyor',
    wrong: 'Şifre doğru değil.',
    limited: 'Çok fazla deneme yapıldı. 10 dakika sonra tekrar deneyin.',
  },
  en: {
    meta: 'Files for you',
    other: 'Türkçe',
    otherLang: 'tr',
    from: (name: string) => `${name} sent you files`,
    files: (n: number) => (n === 1 ? '1 file' : `${n} files`),
    until: (d: string) => `Available until ${d}`,
    all: 'Download all',
    one: 'Download',
    download: (name: string) => `Download ${name}`,
    started: 'Download started. If the browser asks, allow multiple files.',
    goneTitle: 'This link is no longer open',
    gone: 'The transfer may have expired or been removed, or the address was copied incompletely. Ask the sender for a new link.',
    lockedTitle: 'These files are protected',
    locked: 'Ask the person who sent you the link for the password.',
    password: 'Password',
    open: 'Show files',
    checking: 'Checking',
    wrong: 'That password is not right.',
    limited: 'Too many attempts. Try again in 10 minutes.',
  },
} as const;

/** Link previews in chats show this, so nothing about the transfer itself. */
export async function generateMetadata(): Promise<Metadata> {
  const title = COPY[await getServerLang()].meta;
  return { title, description: 'f/2.8 Transfer', openGraph: { title, description: 'f/2.8 Transfer' }, robots: { index: false, follow: false } };
}

/** File names have no spaces: lets a long one wrap after _ and - instead of in the middle of a word. */
const breakable = (name: string) =>
  name.split(/(?<=[_-])/).map((part, i) => (
    <Fragment key={i}>
      {i > 0 ? <wbr /> : null}
      {part}
    </Fragment>
  ));

/** What a client sees: no account, no upload, only their files. */
export default async function TransferDownloadPage({ params }: { params: Promise<{ token: string }> }) {
  const [{ token }, lang] = await Promise.all([params, getServerLang()]);
  const t = COPY[lang];
  const doc = await resolveTransfer(token);
  const bar = (
    <a className="tx__tool" href={`?lang=${t.otherLang}`} hrefLang={t.otherLang} lang={t.otherLang}>
      {t.other}
    </a>
  );

  if (!doc) {
    return (
      <TransferShell lang={lang} bar={bar} centered>
        <div className="tx-body">
          <h1 className="heading-lg">{t.goneTitle}</h1>
          <p className="tx-text">{t.gone}</p>
        </div>
      </TransferShell>
    );
  }

  if (!isUnlocked(doc, (await cookies()).get(unlockCookieName(doc))?.value)) {
    return (
      <TransferShell lang={lang} bar={bar} centered>
        <div className="tx-body">
          <h1 className="heading-lg">{t.lockedTitle}</h1>
          <p className="tx-text">{t.locked}</p>
          <UnlockForm token={token} copy={{ password: t.password, open: t.open, checking: t.checking, wrong: t.wrong, limited: t.limited }} />
        </div>
      </TransferShell>
    );
  }

  const until = new Date(doc.expiresAt).toLocaleDateString(lang === 'tr' ? 'tr-TR' : 'en-GB', {
    timeZone: 'Europe/Istanbul',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const base = `/api/transfer/${token}`;
  return (
    <TransferShell lang={lang} bar={bar} centered>
      <div className="tx-form tx-form--get">
        <DownloadPreview
          token={token}
          title={doc.title}
          lang={lang}
          files={doc.files.map(({ _key, name, size, mime }) => ({ _key, name, size, mime }))}
        />
        <div className="tx-side">
          <div className="tx-scroll">
            <div>
              <p className="tx-kicker">{t.from(doc.createdBy.name)}</p>
              <h1 className="heading-lg tx-title">{breakable(doc.title.replace(/\.[a-z0-9]{2,5}$/i, ''))}</h1>
            </div>
            {doc.message ? <p className="tx-text tx-text--message">{doc.message}</p> : null}
            <div>
              <p className="tx-sum">
                {t.files(doc.files.length)}, {formatBytes(doc.totalSize, lang)}
              </p>
              <ul className="tx-files">
                {doc.files.map((f) => (
                  <li key={f._key}>
                    <p>
                      <span className="tx-files__full">{breakable(f.name)}</span>
                      <span className="tx-files__size">{formatBytes(f.size, lang)}</span>
                    </p>
                    {/* A download route, not a page: next/link would prefetch and count it. */}
                    <a className="tx-get" href={`${base}/${f._key}`} rel="nofollow" aria-label={t.download(f.name)}>
                      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                        <path d="M8 2v8.5M4.5 7.5 8 11l3.5-3.5M2.5 14h11" />
                      </svg>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <div className="tx-foot">
            <DownloadAll
              urls={doc.files.map((f) => `${base}/${f._key}`)}
              copy={{ all: t.all, one: t.one, started: t.started }}
            />
            {isForever(doc.expiresAt) ? null : <p className="tx-hint">{t.until(until)}</p>}
          </div>
        </div>
      </div>
    </TransferShell>
  );
}
