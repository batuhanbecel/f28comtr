import { ROLE_LABELS, type AdminRole } from '@/lib/admin/permissions';

/** Role label in mono caps with a hairline frame (no fills, no pills). */
export function RoleBadge({ role }: { role: AdminRole }) {
  return <span className={`a-role a-role--${role}`}>{ROLE_LABELS[role] ?? role}</span>;
}
