'use client';

import { useState } from 'react';

import { EditorialButton } from '@/components/EditorialButton';
import { formatBytes } from '@/lib/transfer/shared';
import { downloadZip, type ZipFile } from '@/lib/transfer/zipDownload';

const GAP_MS = 1200;

const COPY = {
  tr: {
    all: 'Tümünü indir',
    one: 'İndir',
    busy: 'Zip indiriliyor',
    stay: 'Bitene kadar bu sekmeyi kapatmayın.',
    done: 'Zip indirildi.',
    failed: 'İndirme yarım kaldı. Tekrar deneyin ya da dosyaları tek tek indirin.',
    started: 'İndirme başladı. Tarayıcı sorarsa birden fazla dosyaya izin verin.',
  },
  en: {
    all: 'Download all',
    one: 'Download',
    busy: 'Downloading zip',
    stay: 'Keep this tab open until it is done.',
    done: 'Zip downloaded.',
    failed: 'The download stopped halfway. Try again, or download the files one by one.',
    started: 'Download started. If the browser asks, allow multiple files.',
  },
} as const;

/** One hidden frame per file: a second navigation of the page would cancel the first download. */
async function oneByOne(files: ZipFile[]) {
  for (const [i, file] of files.entries()) {
    if (i > 0) await new Promise((r) => setTimeout(r, GAP_MS));
    const frame = document.createElement('iframe');
    frame.hidden = true;
    frame.src = file.url;
    document.body.append(frame);
    setTimeout(() => frame.remove(), 120_000);
  }
}

/** One file as it is, several as a zip; file by file only where the browser cannot make one. */
export function DownloadAll({ files, title, lang }: { files: ZipFile[]; title: string; lang: 'tr' | 'en' }) {
  const t = COPY[lang];
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'failed' | 'started'>('idle');
  const [sent, setSent] = useState(0);
  const total = files.reduce((n, f) => n + f.size, 0);
  const several = files.length > 1;
  const busy = state === 'busy';

  async function download() {
    if (!several) return oneByOne(files);
    setSent(0);
    setState('busy');
    let shown = 0;
    try {
      const result = await downloadZip(files, title, (bytes) => {
        // A few updates a second are enough; chunks arrive far more often.
        if (Date.now() - shown < 250) return;
        shown = Date.now();
        setSent(bytes);
      });
      if (result === 'unsupported') await oneByOne(files);
      setState(result === 'unsupported' ? 'started' : result === 'done' ? 'done' : 'idle');
    } catch {
      setState('failed');
    }
  }

  return (
    <>
      <EditorialButton variant="primary" className="tx-submit" onClick={download} disabled={busy} aria-busy={busy}>
        {busy ? t.busy : several ? t.all : t.one}
      </EditorialButton>
      {busy ? (
        <p className="tx-hint tx-progress" aria-hidden="true">
          <span>
            {formatBytes(sent, lang)} / {formatBytes(total, lang)}
          </span>
        </p>
      ) : null}
      <p className="tx-hint tx-status" role="status">
        {state === 'idle' ? '' : busy ? t.stay : t[state]}
      </p>
    </>
  );
}
