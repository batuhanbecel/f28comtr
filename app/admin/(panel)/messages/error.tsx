'use client';

import { ErrorState } from '../../_ui/ErrorState';

export default function MessagesError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="a-page">
      <ErrorState title="Mesajlar yüklenemedi" detail="Bağlantıyı kontrol edip tekrar deneyin." retry={reset} />
    </div>
  );
}
