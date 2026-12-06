'use client';

import { useState, useTransition } from 'react';

import { Button } from '../../_ui/Button';
import { ConfirmDialog } from '../../_ui/ConfirmDialog';
import { useToast } from '../../_ui/Toast';
import { purgeSiteCacheAction } from './actions';

/** "Siteyi yenile" with a confirm dialog (cache.purge; the page hides it otherwise). */
export function CachePurgeButton() {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();

  const run = () =>
    start(async () => {
      const r = await purgeSiteCacheAction();
      setOpen(false);
      if (r.ok) toast.success(`Site yenilendi (${r.paths} sayfa yolu). Değişiklikler ilk ziyarette görünür.`);
      else toast.error(r.error);
    });

  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)} disabled={pending}>
        {pending ? 'Yenileniyor…' : 'Siteyi yenile'}
      </Button>
      <ConfirmDialog
        open={open}
        title="Site önbelleği yenilensin mi?"
        confirmLabel="Siteyi yenile"
        tone="primary"
        busy={pending}
        onConfirm={run}
        onCancel={() => setOpen(false)}
      >
        Tüm sayfalar bir sonraki ziyarette Sanity&apos;den yeniden oluşturulur. İçerik değişmez; ilk açılışlar birkaç saniye
        yavaş olabilir. Normalde gerekmez: yayınlar kendi sayfalarını zaten yeniler.
      </ConfirmDialog>
    </>
  );
}
