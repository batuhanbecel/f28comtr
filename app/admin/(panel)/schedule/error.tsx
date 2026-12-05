'use client';

import { ErrorState } from '../../_ui/ErrorState';

export default function ScheduleError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="a-page">
      <ErrorState title="Planlı yayınlar yüklenemedi" detail="Bağlantıyı kontrol edip tekrar deneyin." retry={reset} />
    </div>
  );
}
