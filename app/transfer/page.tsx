import type { Metadata } from 'next';
import { headers } from 'next/headers';

import { logoutAction } from '@/app/admin/_lib/actions';
import { EditorialButton } from '@/components/EditorialButton';
import { getAdminUser } from '@/lib/admin/auth';
import { can } from '@/lib/admin/permissions';
import { isDriveConfigured } from '@/lib/transfer/drive';
import { listTransfers } from '@/lib/transfer/store';

import { SendPanel } from './SendPanel';
import { TransferShell } from './TransferShell';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'Transfer',
  description: 'f/2.8 dosya transferi',
  robots: { index: false, follow: false },
};

function Notice({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="tx-body">
      <h1 className="heading-lg">{title}</h1>
      <div className="tx-text">{children}</div>
      {action}
    </div>
  );
}

/** Send page (Turkish: only the team sees it). */
export default async function TransferPage() {
  const user = await getAdminUser();

  if (!user || !can(user.role, 'transfer.send')) {
    return (
      <TransferShell lang="tr">
        <Notice
          title="Dosya gönder"
          action={
            <EditorialButton href="/admin/login?next=/transfer" variant="primary" className="tx-submit">
              Giriş yap
            </EditorialButton>
          }
        >
          <p>Dosya göndermek için f/2.8 hesabınızla giriş yapın.</p>
          <p>Size dosya gönderildiyse e-postadaki ya da mesajdaki bağlantıyı açın; hesap gerekmez.</p>
        </Notice>
      </TransferShell>
    );
  }

  const bar = (
    <>
      <span className="tx__user">{user.name}</span>
      <form action={logoutAction}>
        <button type="submit" className="tx__tool">
          Çıkış
        </button>
      </form>
    </>
  );

  if (user.mustChangePassword) {
    return (
      <TransferShell lang="tr" bar={bar}>
        <Notice
          title="Önce şifrenizi değiştirin"
          action={
            <EditorialButton href="/admin/profile" variant="primary" className="tx-submit">
              Şifre değiştir
            </EditorialButton>
          }
        >
          <p>Geçici şifreyle dosya gönderilemez. Yeni şifrenizi belirledikten sonra bu sayfaya dönün.</p>
        </Notice>
      </TransferShell>
    );
  }

  if (!isDriveConfigured()) {
    return (
      <TransferShell lang="tr" bar={bar}>
        <Notice title="Google Drive bağlı değil">
          <p>Transfer sayfası hazır, ama dosyaların gideceği Drive hesabı henüz bağlanmadı.</p>
          <p>Bağlantı kurulunca bu sayfa kendiliğinden açılır.</p>
        </Notice>
      </TransferShell>
    );
  }

  const transfers = await listTransfers(user, `${(await headers()).get('x-forwarded-proto') ?? 'http'}://${(await headers()).get('host')}`).catch(
    (err) => {
      console.error('[transfer] list failed', err instanceof Error ? err.message : 'unknown');
      return null;
    },
  );
  return (
    <TransferShell lang="tr" bar={bar}>
      <SendPanel transfers={transfers} showSender={can(user.role, 'transfer.manage')} />
    </TransferShell>
  );
}
