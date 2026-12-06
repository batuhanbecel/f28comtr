'use client';

import { lockBannerText, type EditLock } from '@/lib/admin/locks.shared';

import { Button } from './Button';
import { Icon } from './Icon';
import { RelativeTime } from './RelativeTime';

/**
 * "Ayşe bu içeriği düzenliyor" + Devral. Informational: saving keeps
 * working, the last save of a field wins.
 */
export function LockBanner({
  holder,
  onTakeOver,
  busy,
}: {
  holder: EditLock;
  onTakeOver: () => void;
  busy?: boolean;
}) {
  return (
    <div className="a-banner a-edx-banner a-edx-banner--lock" role="status">
      <Icon name="eye" size={16} />
      <p className="a-edx-banner__text">
        <strong>{lockBannerText(holder)}</strong>{' '}
        <span className="a-faint">
          · son etkinlik <RelativeTime iso={holder.heartbeatAt} />
        </span>
        <span className="a-edx-banner__hint">
          Kaydetmeye devam edebilirsiniz; aynı alanı ikiniz de değiştirirseniz son kaydedilen geçerli olur.
        </span>
      </p>
      <Button size="sm" variant="secondary" onClick={onTakeOver} disabled={busy}>
        {busy ? 'Devralınıyor…' : 'Devral'}
      </Button>
    </div>
  );
}
