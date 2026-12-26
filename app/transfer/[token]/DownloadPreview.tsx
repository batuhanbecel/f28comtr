'use client';

import { useState } from 'react';

import { PreviewGallery, PreviewStrip, type PreviewFile } from '../Preview';

/** The client's preview: a strip on the card that opens the full-screen gallery. */
export function DownloadPreview({ token, title, files, lang }: { token: string; title: string; files: PreviewFile[]; lang: 'tr' | 'en' }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <PreviewStrip base={`/api/transfer/${token}`} files={files} lang={lang} onOpen={() => setOpen(true)} />
      {open ? <PreviewGallery token={token} title={title} files={files} lang={lang} start={files.length === 1 ? files[0]._key : null} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
