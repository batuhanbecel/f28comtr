'use client';

import { useState } from 'react';

import { EditorialButton } from '@/components/EditorialButton';

const GAP_MS = 1200;

export function DownloadAll({ urls, copy }: { urls: string[]; copy: { all: string; one: string; started: string } }) {
  /** Files started so far while busy, else null. */
  const [begun, setBegun] = useState<number | null>(null);
  const [started, setStarted] = useState(false);

  async function downloadAll() {
    for (const [i, url] of urls.entries()) {
      setBegun(i + 1);
      // One hidden frame per file: a second navigation of the page would cancel the first download.
      if (i > 0) await new Promise((r) => setTimeout(r, GAP_MS));
      const frame = document.createElement('iframe');
      frame.hidden = true;
      frame.src = url;
      document.body.append(frame);
      setTimeout(() => frame.remove(), 120_000);
    }
    setBegun(null);
    setStarted(true);
  }

  const label = urls.length === 1 ? copy.one : copy.all;
  return (
    <>
      <EditorialButton variant="primary" className="tx-submit" onClick={downloadAll} disabled={begun !== null} aria-busy={begun !== null}>
        {begun !== null && urls.length > 1 ? `${label} (${begun} / ${urls.length})` : label}
      </EditorialButton>
      <p className="tx-hint tx-status" role="status">
        {started && urls.length > 1 ? copy.started : ''}
      </p>
    </>
  );
}
