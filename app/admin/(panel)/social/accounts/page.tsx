import type { Metadata } from 'next';

import { requireCapability } from '@/lib/admin/auth';
import { listSocialAccounts } from '@/lib/admin/socialAccounts';

import { PageHeader } from '../../../_ui/PageHeader';
import { ButtonLink } from '../../../_ui/Button';
import { withDaysLeft } from '../accountDays';
import '../social.css';
import { AccountsManager } from './AccountsManager';

export const metadata: Metadata = { title: 'Instagram hesapları' };

export default async function SocialAccountsPage() {
  await requireCapability('social.accounts');
  const accounts = withDaysLeft(await listSocialAccounts(), new Date());
  return (
    <div className="a-page">
      <PageHeader
        index="14"
        title="Instagram hesapları"
        intro="Paylaşım yapılacak hesapları bağlayın. Her hesabın anahtarı panelde saklanır ve haftada bir otomatik yenilenir."
        actions={
          <ButtonLink href="/admin/social" variant="ghost">
            Paylaşımlara dön
          </ButtonLink>
        }
      />
      <AccountsManager accounts={accounts} />
    </div>
  );
}
