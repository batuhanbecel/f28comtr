'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { formatBytes, type TransferFile } from '@/lib/transfer/shared';

import { DownloadAll } from './[token]/DownloadAll';
import { countPreviewAction } from './actions';
import { FileGlyph } from './FileGlyph';
import { FileName } from './FileName';

export type PreviewFile = Pick<TransferFile, '_key' | 'name' | 'size' | 'mime'>;

const COPY = {
  tr: {
    close: 'Kapat',
    back: 'Tüm dosyalar',
    prev: 'Önceki dosya',
    next: 'Sonraki dosya',
    show: 'Önizle',
    open: (n: string) => `${n} dosyasını önizle`,
    get: (n: string) => `${n} dosyasını indir`,
    download: 'İndir',
    files: (n: number) => `${n} dosya`,
    none: 'Bu dosyanın önizlemesi yok ya da henüz hazırlanıyor. İndirerek açabilirsiniz.',
  },
  en: {
    close: 'Close',
    back: 'All files',
    prev: 'Previous file',
    next: 'Next file',
    show: 'Preview',
    open: (n: string) => `Preview ${n}`,
    get: (n: string) => `Download ${n}`,
    download: 'Download',
    files: (n: number) => (n === 1 ? '1 file' : `${n} files`),
    none: 'This file has no preview, or it is still being prepared. Download it to open it.',
  },
} as const;

const extension = (name: string) => /\.([A-Za-z0-9]{1,5})$/.exec(name)?.[1].toUpperCase() ?? '';
/** Video, PDF and Office open in Google's viewer; everything else shows Google's picture. */
const inViewer = (f: PreviewFile) =>
  /^(video|audio|text)\/|pdf|msword|officedocument|ms-excel|ms-powerpoint/.test(f.mime) || /\.(mp4|mov|m4v|webm|pdf|docx?|xlsx?|pptx?|mp3|wav|txt)$/i.test(f.name);

/** Google's picture of a file, or a drawing of its type when there is none. */
export function Thumb({ base, file, size = 'thumb', alt = '', onNone }: { base: string; file: PreviewFile; size?: 'thumb' | 'large'; alt?: string; onNone?: () => void }) {
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const image = useRef<HTMLImageElement>(null);
  // A big picture is painted a moment after it has loaded.
  const shown = (img: HTMLImageElement) => void img.decode().then(() => setReady(true), () => setReady(true));
  // It may have failed before React attached onError.
  useEffect(() => {
    if (!image.current?.complete) return;
    if (image.current.naturalWidth === 0) setFailed(true);
    else shown(image.current);
  }, []);
  useEffect(() => {
    if (failed) onNone?.();
  }, [failed, onNone]);
  return (
    <span className="tx-thumb">
      {/* Also while the picture is on its way: Google can take a few seconds. */}
      {ready ? null : <FileGlyph name={file.name} mime={file.mime} label={extension(file.name)} />}
      {failed ? null : (
        // eslint-disable-next-line @next/next/no-img-element -- private, per-link route: the image optimizer cannot send the visitor's cookie.
        <img
          ref={image}
          data-ready={ready || undefined}
          src={`${base}/${file._key}?view=${size}`}
          alt={alt}
          loading="lazy"
          decoding="async"
          onLoad={(e) => shown(e.currentTarget)}
          onError={() => setFailed(true)}
        />
      )}
    </span>
  );
}

/** Strip of up to four pictures; opens the full-screen preview. */
export function PreviewStrip({ base, files, lang, onOpen }: { base: string; files: PreviewFile[]; lang: 'tr' | 'en'; onOpen: () => void }) {
  const [none, setNone] = useState(false);
  const onNone = useCallback(() => setNone(true), []);
  // A single file that cannot be shown: nothing to open.
  const closed = none && files.length === 1 && !inViewer(files[0]);
  return (
    <button type="button" className="tx-strip" disabled={closed} aria-label={closed ? files[0].name : undefined} onClick={onOpen}>
      {files.slice(0, 4).map((f) => (
        <Thumb key={f._key} base={base} file={f} onNone={onNone} />
      ))}
      {closed ? null : <span className="tx-strip__label">{COPY[lang].show}</span>}
    </button>
  );
}

/** Full-screen gallery of a transfer. `start` opens one file at once. */
export function PreviewGallery({
  token,
  title,
  files,
  lang,
  start,
  onClose,
}: {
  token: string;
  title: string;
  files: PreviewFile[];
  lang: 'tr' | 'en';
  start: string | null;
  onClose: () => void;
}) {
  const t = COPY[lang];
  const base = `/api/transfer/${token}`;
  const dialog = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState(() => files.findIndex((f) => f._key === start));
  const current = files[index];
  const counted = useRef(false);

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    if (counted.current) return;
    counted.current = true;
    void countPreviewAction(token).catch(() => undefined);
  }, [token]);

  const step = (by: number) => setIndex((i) => (i + by + files.length) % files.length);

  // On the window: the button that opened a file is gone, and focus with it.
  const viewing = index >= 0;
  const count = files.length;
  useEffect(() => {
    if (!viewing || count < 2) return;
    const arrows = (e: KeyboardEvent) => {
      const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (by) setIndex((i) => (i + by + count) % count);
    };
    window.addEventListener('keydown', arrows);
    return () => window.removeEventListener('keydown', arrows);
  }, [viewing, count]);

  return (
    <dialog
      ref={dialog}
      className="tx-gallery"
      aria-label={title}
      onClose={onClose}
      onCancel={(e) => {
        // Escape first leaves the single file, then the gallery.
        if (!current || count === 1) return;
        e.preventDefault();
        setIndex(-1);
      }}
    >
      {current ? (
        <div className="tx-view">
          <div className="tx-view__bar">
            <button type="button" className="tx-close" onClick={() => (count === 1 ? dialog.current?.close() : setIndex(-1))}>
              {count === 1 ? <span className="tx-x" aria-hidden="true" /> : <Arrow d="M12 4 6 10l6 6" />}
              <span className="tx-close__text">{count === 1 ? t.close : t.back}</span>
            </button>
            <p className="tx-view__name">
              <FileName name={current.name} />
              <span className="tx-files__size">{formatBytes(current.size, lang)}</span>
            </p>
            <a className="btn-editorial btn-editorial--primary tx-submit" href={`${base}/${current._key}`} rel="nofollow" aria-label={t.get(current.name)}>
              {t.download}
            </a>
          </div>
          <div className="tx-view__stage">
            {inViewer(current) ? (
              // No allow-popups: the viewer's own "open in a new window" button would lead to Google Drive.
              <iframe
                key={current._key}
                src={`${base}/${current._key}?view=embed`}
                title={current.name}
                sandbox="allow-scripts allow-same-origin"
                allow="autoplay; fullscreen"
              />
            ) : (
              <Large key={current._key} base={base} file={current} none={t.none} />
            )}
          </div>
          {files.length > 1 ? (
            <div className="tx-view__nav">
              <button type="button" className="tx-square" aria-label={t.prev} onClick={() => step(-1)}>
                <Arrow d="M12 4 6 10l6 6" />
              </button>
              <span>
                {index + 1} / {files.length}
              </span>
              <button type="button" className="tx-square" aria-label={t.next} onClick={() => step(1)}>
                <Arrow d="m8 4 6 6-6 6" />
              </button>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="tx-gallery__page">
          <button type="button" className="tx-close" onClick={() => dialog.current?.close()}>
            <span className="tx-x" aria-hidden="true" />
            {t.close}
          </button>
          <header className="tx-gallery__head">
            <div>
              <h2 className="heading-lg">{title}</h2>
              <p className="tx-hint">
                {t.files(files.length)}, {formatBytes(files.reduce((n, f) => n + f.size, 0), lang)}
              </p>
            </div>
            <div className="tx-gallery__get">
              <DownloadAll
                files={files.map((f) => ({ url: `${base}/${f._key}`, name: f.name, size: f.size }))}
                title={title}
                lang={lang}
              />
            </div>
          </header>
          <ul className="tx-wall">
            {files.map((f, i) => (
              <li key={f._key}>
                <button type="button" aria-label={t.open(f.name)} onClick={() => setIndex(i)}>
                  <Thumb base={base} file={f} />
                </button>
                <p>
                  <FileName name={f.name} />
                  <span className="tx-files__size">{formatBytes(f.size, lang)}</span>
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </dialog>
  );
}

function Arrow({ d }: { d: string }) {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

function Large({ base, file, none }: { base: string; file: PreviewFile; none: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <div className="tx-view__none">
        <FileGlyph name={file.name} mime={file.mime} label={extension(file.name)} />
        <p className="tx-text">{none}</p>
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- see Thumb
    <img src={`${base}/${file._key}?view=large`} alt={file.name} onError={() => setFailed(true)} />
  );
}
