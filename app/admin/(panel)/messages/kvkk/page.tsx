import type { Metadata } from 'next';
import Link from 'next/link';

import { requireCapability } from '@/lib/admin/auth';
import { KVKK_NOTE } from '@/lib/admin/messages.shared';

import { PageHeader } from '../../../_ui/PageHeader';
import '../messages.css';
import { KvkkTool } from './KvkkTool';

export const metadata: Metadata = { title: 'KVKK aracı — Mesajlar' };

export default async function KvkkPage() {
  await requireCapability('messages.export');
  return (
    <div className="a-page">
      <p>
        <Link className="a-link" href="/admin/messages">
          ← Mesajlar
        </Link>
      </p>
      <PageHeader index="11" title="KVKK aracı" intro={KVKK_NOTE} />
      <KvkkTool />
    </div>
  );
}
