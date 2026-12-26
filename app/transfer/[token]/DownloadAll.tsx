'use client';

import { useState } from 'react';

import { EditorialButton } from '@/components/EditorialButton';

/** Above this many files Google's own zip download (the Drive folder) is the better way. */
const MAX_DIRECT = 20;
const GAP_MS = 1200;

export function DownloadAll({
  urls,
  folder,
  copy,
}: {
  urls: string[];
  folder: string;
  copy: { all: string; one: string; drive: string; started: string };
}) {
  const [state, setState] = useState<'idle' | 'busy' | 'started'>('idle');
  const direct = urls.length <= MAX_DIRECT;

  async function downloadAll() {
    setState('busy');
    for (const [i, url] of urls.entries()) {
      // One hidden frame per file: a second navigation of the page would cancel the first download.
      if (i > 0) await new Promise((r) => setTimeout(r, GAP_MS));
      const frame = document.createElement('iframe');
      frame.hidden = true;
      frame.src = url;
      document.body.append(frame);
      setTimeout(() => frame.remove(), 120_000);
    }
    setState('started');
  }

  return (
    <>
      {direct ? (
        <EditorialButton variant="primary" className="tx-submit" onClick={downloadAll} disabled={state === 'busy'} aria-busy={state === 'busy'}>
          {urls.length === 1 ? copy.one : copy.all}
        </EditorialButton>
      ) : null}
      {urls.length > 1 ? (
        <a className={direct ? 'tx-textbtn' : 'btn-editorial btn-editorial--primary tx-submit'} href={folder} target="_blank" rel="noopener noreferrer nofollow">
          {copy.drive}
        </a>
      ) : null}
      <p className="tx-hint tx-status" role="status">
        {state === 'started' && urls.length > 1 ? copy.started : ''}
      </p>
    </>
  );
}
