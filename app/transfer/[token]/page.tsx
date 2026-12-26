import type { Metadata } from 'next';
import { cookies, headers } from 'next/headers';
import { cache, Fragment } from 'react';

import { getContactInfo } from '@/lib/cms';
import { getServerLang } from '@/lib/serverLang';
import { formatBytes, isForever } from '@/lib/transfer/shared';
import { isUnlocked, pendingTransfer, resolveTransfer, unlockCookieName } from '@/lib/transfer/store';

import { TransferShell } from '../TransferShell';
import { DownloadAll } from './DownloadAll';
import { DownloadPreview } from './DownloadPreview';
import { RefreshWhenReady } from './RefreshWhenReady';
import { UnlockForm } from './UnlockForm';

export const dynamic = 'force-dynamic';

const COPY = {
  tr: {
    other: 'English',
    otherLang: 'en',
    from: (name: string) => `${name} (f/2.8) size dosya gönderdi`,
    files: (n: number) => `${n} dosya`,
    until: (d: string) => `son gün ${d}`,
    download: (name: string) => `${name} dosyasını indir`,
    goneTitle: 'Bu bağlantı artık açık değil',
    gone: 'Transferin süresi dolmuş, silinmiş ya da adres eksik kopyalanmış olabilir. Gönderenden yeni bir bağlantı isteyin.',
    pendingTitle: 'Dosyalar yükleniyor',
    pending: 'Gönderen dosyaları hâlâ yüklüyor. Bu sayfayı açık bırakın; bitince dosyalar burada görünür.',
    help: 'Yardım için:',
    lockedTitle: 'Dosyalar şifreli',
    locked: 'Şifreyi size bağlantıyı gönderen kişiden alabilirsiniz.',
    password: 'Şifre',
    open: 'Dosyaları göster',
    checking: 'Kontrol ediliyor',
    wrong: 'Şifre doğru değil.',
    limited: 'Çok fazla deneme yapıldı. 10 dakika sonra tekrar deneyin.',
  },
  en: {
    other: 'Türkçe',
    otherLang: 'tr',
    from: (name: string) => `${name} (f/2.8) sent you files`,
    files: (n: number) => (n === 1 ? '1 file' : `${n} files`),
    until: (d: string) => `available until ${d}`,
    download: (name: string) => `Download ${name}`,
    goneTitle: 'This link is no longer open',
    gone: 'The transfer may have expired or been removed, or the address was copied incompletely. Ask the sender for a new link.',
    pendingTitle: 'Files are uploading',
    pending: 'The sender is still uploading. Leave this page open and the files will appear here when they are ready.',
    help: 'Need help?',
    lockedTitle: 'These files are protected',
    locked: 'Ask the person who sent you the link for the password.',
    password: 'Password',
    open: 'Show files',
    checking: 'Checking',
    wrong: 'That password is not right.',
    limited: 'Too many attempts. Try again in 10 minutes.',
  },
} as const;

// Asked for by the metadata and by the page.
const load = cache((token: string) => resolveTransfer(token));
const loadPending = cache((token: string) => pendingTransfer(token));

const withoutExtension = (title: string) => title.replace(/\.[a-z0-9]{2,5}$/i, '');

/** What chats show for the link: the transfer's title and pictures (cover/route.ts), nothing of it behind a password. */
export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const [{ token }, head] = await Promise.all([params, headers()]);
  const doc = await load(token);
  const open = doc && !doc.passwordHash ? doc : null;
  const title = withoutExtension(open?.title ?? (doc ? '' : (await loadPending(token))?.title) ?? '') || 'f/2.8 Transfer';
  // Without words: the services that read this send no language.
  const description = open ? `f/2.8 Transfer, ${formatBytes(open.totalSize)}` : 'f/2.8 Transfer';
  const cover = `${head.get('x-forwarded-proto') ?? 'http'}://${head.get('host')}/transfer/${encodeURIComponent(token)}/cover`;
  const images = [{ url: cover, width: 1200, height: 630, alt: title }];
  return {
    title,
    description,
    openGraph: { title, description, siteName: 'f/2.8 Transfer', images },
    twitter: { card: 'summary_large_image', title, description, images },
    robots: { index: false, follow: false },
  };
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
  const doc = await load(token);
  const bar = (
    <a className="tx__tool" href={`?lang=${t.otherLang}`} hrefLang={t.otherLang} lang={t.otherLang}>
      {t.other}
    </a>
  );

  /** The way to reach us on the pages without files. */
  const help = async () => {
    const { email } = await getContactInfo(lang);
    return email ? (
      <p className="tx-hint">
        {t.help}{' '}
        <a className="tx-textbtn" href={`mailto:${email}`}>
          {email}
        </a>
      </p>
    ) : null;
  };

  if (!doc) {
    const pending = (await loadPending(token)) !== null;
    return (
      <TransferShell lang={lang} bar={bar} centered>
        <div className="tx-body">
          <h1 className="heading-lg">{pending ? t.pendingTitle : t.goneTitle}</h1>
          <p className="tx-text">{pending ? t.pending : t.gone}</p>
          {pending ? <RefreshWhenReady /> : null}
          {await help()}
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
          {await help()}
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
  // One file named like the transfer: its name is the title, a list would only repeat it.
  const single = doc.files.length === 1 && withoutExtension(doc.title) === withoutExtension(doc.files[0].name);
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
              <h1 className="heading-lg tx-title">{breakable(single ? doc.files[0].name : withoutExtension(doc.title))}</h1>
              <p className="tx-sum">
                {t.files(doc.files.length)}, {formatBytes(doc.totalSize, lang)}
                {isForever(doc.expiresAt) ? '' : `, ${t.until(until)}`}
              </p>
            </div>
            {doc.message ? <p className="tx-text tx-text--message">{doc.message}</p> : null}
            {single ? null : (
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
            )}
          </div>
          <div className="tx-foot">
            <DownloadAll
              files={doc.files.map((f) => ({ url: `${base}/${f._key}`, name: f.name, size: f.size }))}
              title={doc.title}
              lang={lang}
            />
          </div>
        </div>
      </div>
    </TransferShell>
  );
}
