'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';

import { Button } from '../../_ui/Button';

/** Re-runs the server checks (router.refresh). */
export function RecheckButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button variant="secondary" onClick={() => start(() => router.refresh())} disabled={pending} aria-busy={pending || undefined}>
      {pending ? 'Kontrol ediliyor…' : 'Yeniden kontrol et'}
    </Button>
  );
}
