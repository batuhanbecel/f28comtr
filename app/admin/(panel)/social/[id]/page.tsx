import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { requireCapability } from '@/lib/admin/auth';
import { getSocialPost } from '@/lib/admin/social';
import { listSocialAccounts } from '@/lib/admin/socialAccounts';
import { isBlobConfigured } from '@/lib/admin/socialBlob';

import '../social.css';
import { SocialEditor } from '../SocialEditor';

export const metadata: Metadata = { title: 'Instagram paylaşımı' };

export default async function SocialPostPage({ params }: { params: Promise<{ id: string }> }) {
  await requireCapability('social.view');
  const { id } = await params;
  const [row, accounts] = await Promise.all([getSocialPost(decodeURIComponent(id)), listSocialAccounts()]);
  if (!row) notFound();
  return (
    <SocialEditor
      key={`${row.id}:${row.status}:${row.updatedAt ?? ''}`}
      row={row}
      accounts={accounts.map(({ id: accountId, userId, username }) => ({ id: accountId, userId, ...(username ? { username } : {}) }))}
      videoStorage={isBlobConfigured()}
    />
  );
}
