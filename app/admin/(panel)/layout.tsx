import { cookies } from 'next/headers';

import { enforcePasswordChange, requireAdmin, toPublicUser } from '@/lib/admin/auth';
import { ADMIN_THEME_COOKIE } from '@/lib/admin/constants';
import { maybeSweep } from '@/lib/admin/cronJobs';
import { countUnreadMessages } from '@/lib/admin/messages';
import { can } from '@/lib/admin/permissions';

import { AdminShell } from '../_shell/AdminShell';

/** Authenticated panel: every page under (panel) renders inside the shell. */
export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAdmin();
  // Temporary password → /admin/profile?zorunlu=1 (path from proxy's x-admin-path).
  await enforcePasswordChange(user);
  // Due scheduled publishes run after the response (throttled to once a minute per instance).
  maybeSweep();
  const theme = (await cookies()).get(ADMIN_THEME_COOKIE)?.value === 'light' ? 'light' : 'dark';

  let unreadCount = 0;
  if (can(user.role, 'messages.view')) {
    try {
      unreadCount = await countUnreadMessages();
    } catch (err) {
      console.error('[admin/layout] unread count failed', err instanceof Error ? err.message : 'unknown');
    }
  }

  return (
    <AdminShell initialTheme={theme} user={toPublicUser(user)} unreadCount={unreadCount}>
      {children}
    </AdminShell>
  );
}
