'use client';

import { Button } from '../_ui/Button';
import { EmptyState } from '../_ui/EmptyState';

/** Panel-level error boundary: the shell stays, the section shows what failed. */
export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="a-page">
      <EmptyState
        title="Bu bölüm yüklenemedi"
        action={
          <Button variant="primary" onClick={reset}>
            Tekrar dene
          </Button>
        }
      >
        {error.message?.includes('SANITY_API_WRITE_TOKEN')
          ? 'Sunucuda SANITY_API_WRITE_TOKEN tanımlı değil — panel Sanity’ye bağlanamıyor.'
          : 'Sanity’ye ulaşılamadı ya da beklenmeyen bir hata oluştu. Birkaç saniye sonra tekrar deneyin.'}
        {error.digest ? <span className="a-mono a-faint"> ({error.digest})</span> : null}
      </EmptyState>
    </div>
  );
}
