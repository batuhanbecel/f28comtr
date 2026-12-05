'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';

import { ErrorState } from '../../_ui/ErrorState';

/** Server-side load failure with a retry that re-runs the page loader. */
export function LoadError({ title, detail }: { title: string; detail?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <div aria-busy={pending || undefined}>
      <ErrorState title={title} detail={detail} retry={() => start(() => router.refresh())} />
    </div>
  );
}
