'use client';

import { ErrorState } from '../../_ui/ErrorState';

export default function SocialError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="a-page">
      <ErrorState title="Instagram sayfası yüklenemedi" detail="Bağlantıyı kontrol edip tekrar deneyin." retry={reset} />
    </div>
  );
}
