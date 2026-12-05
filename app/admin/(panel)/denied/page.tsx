import type { Metadata } from 'next';

import { requireAdmin } from '@/lib/admin/auth';

import { AccessDenied } from '../../_ui/AccessDenied';

export const metadata: Metadata = { title: 'Erişim yok' };

/** requireCapability() sends signed-in users without the capability here. */
export default async function DeniedPage() {
  await requireAdmin();
  return <AccessDenied />;
}
