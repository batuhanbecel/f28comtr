import type { Metadata } from 'next';
import Link from 'next/link';
import { cookies, headers } from 'next/headers';

import { logoutAction } from '@/app/admin/_lib/actions';
import { EditorialButton } from '@/components/EditorialButton';
import { getAdminUser } from '@/lib/admin/auth';
import { googleLoginHref, isGoogleLoginConfigured } from '@/lib/admin/googleLogin';
import { can } from '@/lib/admin/permissions';
import { isDriveConfigured, storageUsage } from '@/lib/transfer/drive';
import { getSiteUrl } from '@/lib/siteUrl';
import { listTransfers } from '@/lib/transfer/store';

import { Rail } from './Rail';
import { SendPanel } from './SendPanel';
import { TransferShell } from './TransferShell';
import { TransfersPanel } from './TransfersPanel';

export const dynamic = 'force-dynamic';
/** Finishing a transfer also prepares pictures of very large files, after the answer. */
export const maxDuration = 300;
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
            isGoogleLoginConfigured() ? (
              <>
                {/* Straight to Google's account list. Not a <Link>: a prefetch would start a sign-in of its own. */}
                <a href={googleLoginHref('/transfer')} className="btn-editorial btn-editorial--primary tx-submit">
                  Google ile giriş yap
                </a>
                <Link href="/admin/login?next=/transfer" className="tx-textbtn">
                  E-posta ve şifreyle gir
                </Link>
              </>
            ) : (
              <EditorialButton href="/admin/login?next=/transfer" variant="primary" className="tx-submit">
                Giriş yap
              </EditorialButton>
            )
          }
        >
          <p>Dosya göndermek için f/2.8 hesabınızla giriş yapın.</p>
          <p>Size dosya gönderildiyse e-postadaki ya da mesajdaki bağlantıyı açın; hesap gerekmez.</p>
        </Notice>
      </TransferShell>
    );
  }

  const rail = (
    <Rail home={getSiteUrl()} showPanel={can(user.role, 'content.edit')} folded={(await cookies()).get('f28_tx_rail')?.value === 'folded'} />
  );
  // On phones the rail is hidden, so the way out sits here.
  const account = (
    <>
      <span className="tx-chip tx__user">{user.name}</span>
      <form action={logoutAction} className="tx__logout">
        <button type="submit" className="tx__tool">
          Çıkış
        </button>
      </form>
    </>
  );

  if (user.mustChangePassword) {
    return (
      <TransferShell lang="tr" rail={rail} bar={account}>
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
      <TransferShell lang="tr" rail={rail} bar={account}>
        <Notice title="Google Drive bağlı değil">
          <p>Transfer sayfası hazır, ama dosyaların gideceği Drive hesabı henüz bağlanmadı.</p>
          <p>Bağlantı kurulunca bu sayfa kendiliğinden açılır.</p>
        </Notice>
      </TransferShell>
    );
  }

  const head = await headers();
  const failed = (what: string) => (err: unknown) => {
    console.error(`[transfer] ${what} failed`, err instanceof Error ? err.message : 'unknown');
    return null;
  };
  const [transfers, usage] = await Promise.all([
    listTransfers(user, `${head.get('x-forwarded-proto') ?? 'http'}://${head.get('host')}`).catch(failed('list')),
    storageUsage().catch(failed('usage')),
  ]);
  return (
    <TransferShell
      lang="tr"
      rail={rail}
      bar={
        <>
          <TransfersPanel transfers={transfers} showSender={can(user.role, 'transfer.manage')} usage={usage} />
          {account}
        </>
      }
    >
      <SendPanel />
    </TransferShell>
  );
}
