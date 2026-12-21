import type { Metadata } from 'next';

import { requireCapability } from '@/lib/admin/auth';
import { getCronTimes } from '@/lib/admin/schedule';
import { listSocialPosts } from '@/lib/admin/social';
import { listSocialAccounts } from '@/lib/admin/socialAccounts';
import { isBlobConfigured } from '@/lib/admin/socialBlob';

import { PageHeader } from '../../_ui/PageHeader';
import { withDaysLeft } from './accountDays';
import { NewSocialButton } from './NewSocialButton';
import { SocialList } from './SocialList';
import './social.css';

export const metadata: Metadata = { title: 'Instagram' };

export default async function SocialPage() {
  await requireCapability('social.view');
  const [rows, accounts, cron] = await Promise.all([listSocialPosts(), listSocialAccounts(), getCronTimes()]);
  return (
    <div className="a-page">
      <PageHeader
        index="14"
        title="Instagram"
        intro="Gönderi, reel, carousel ve story hazırlayın; zamanı gelince panel seçtiğiniz hesapta paylaşır."
        actions={<NewSocialButton defaultAccountId={accounts[0]?.id ?? ''} />}
      />
      <SocialList
        rows={rows}
        accounts={withDaysLeft(accounts, new Date())}
        videoStorage={isBlobConfigured()}
        lastCronAt={cron.lastCronAt}
        lastSweepAt={cron.lastSweepAt}
      />
    </div>
  );
}
