'use client';

import Link from 'next/link';

import { accountLabel } from '@/lib/admin/social.shared';

import { RelativeTime } from '../../_ui/RelativeTime';
import { useAdminUser } from '../../_ui/useAdminUser';
import type { AccountWithDays } from './accountDays';

/** Connected accounts + the scheduler caveat (cron precision). */
export function AccountBanner({
  accounts,
  videoStorage,
  lastCronAt,
  lastSweepAt,
}: {
  accounts: AccountWithDays[];
  videoStorage: boolean;
  lastCronAt?: string;
  lastSweepAt?: string;
}) {
  const user = useAdminUser();
  const manage = user.can('social.accounts') ? (
    <Link className="a-link" href="/admin/social/accounts">
      Hesapları yönet
    </Link>
  ) : null;
  return (
    <div className="soc-account">
      {accounts.length === 0 ? (
        <p className="soc-account__line" role="note">
          Bağlı Instagram hesabı yok. Taslak hazırlayabilirsiniz; paylaşmak için önce bir hesap bağlayın.{' '}
          {user.can('social.accounts') ? (
            <Link className="a-link" href="/admin/social/accounts">
              Hesap bağla (adım adım) →
            </Link>
          ) : (
            'Bir yöneticiden Instagram → Hesaplar sayfasından hesap bağlamasını isteyin.'
          )}
        </p>
      ) : (
        <p className="soc-account__line">
          Hesaplar:{' '}
          {accounts.map((a, i) => (
            <span key={a.id} className={a.lastError || (a.daysLeft ?? 1) <= 0 ? 'soc-error-inline' : undefined}>
              {i ? ', ' : ''}
              <strong>{accountLabel(a)}</strong>
              {a.lastError ? ' (anahtar sorunlu)' : (a.daysLeft ?? 1) <= 0 ? ' (anahtarın süresi doldu)' : ''}
            </span>
          ))}
          {manage ? <> · {manage}</> : null}
        </p>
      )}
      {!videoStorage ? (
        <p className="soc-account__line soc-account__note">
          Video yüklemek için Vercel Blob deposu gerekli (Vercel → Storage → Blob → projeye bağla). Görselli paylaşımlar çalışır.
        </p>
      ) : null}
      <p className="soc-account__note">
        Planlı paylaşımlar zamanı geldikten sonraki ilk kontrolde yapılır: panel açıkken dakikada bir, ayrıca otomatik
        görevde. Vercel Hobby planında otomatik görev günde bir çalışır; saatinde paylaşım için Vercel Pro ya da harici bir
        zamanlayıcı gerekir. Videoların Instagram’da işlenmesi birkaç dakika sürebilir.
      </p>
      <dl className="soc-times">
        <div>
          <dt>Son otomatik kontrol:</dt>
          <dd>{lastCronAt ? <RelativeTime iso={lastCronAt} /> : 'henüz yok'}</dd>
        </div>
        <div>
          <dt>Son panel kontrolü:</dt>
          <dd>{lastSweepAt ? <RelativeTime iso={lastSweepAt} /> : 'henüz yok'}</dd>
        </div>
      </dl>
    </div>
  );
}
