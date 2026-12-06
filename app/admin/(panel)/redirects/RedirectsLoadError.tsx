'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';

import { ErrorState } from '../../_ui/ErrorState';

/** Load failure with a retry that re-runs the page loader. */
export function RedirectsLoadError({ title = 'Yönlendirmeler yüklenemedi.' }: { title?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <div aria-busy={pending || undefined}>
      <ErrorState title={title} detail="Bağlantıyı kontrol edip tekrar deneyin." retry={() => start(() => router.refresh())} />
    </div>
  );
}
