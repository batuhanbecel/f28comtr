import { cookies } from 'next/headers';

import { requireAdmin } from '@/lib/admin/auth';
import { ADMIN_THEME_COOKIE } from '@/lib/admin/constants';

import { AdminShell } from '../_shell/AdminShell';

/** Authenticated panel: every page under (panel) renders inside the shell. */
export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  await requireAdmin();
  const theme = (await cookies()).get(ADMIN_THEME_COOKIE)?.value === 'light' ? 'light' : 'dark';
  return <AdminShell initialTheme={theme}>{children}</AdminShell>;
}
