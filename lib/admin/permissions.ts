/**
 * Roles and capabilities for the /admin panel. Pure and client-safe: the
 * server enforces with `assertCan` / `requireCapability` (lib/admin/auth.ts),
 * the client only uses this to hide what a role cannot do.
 */

export type AdminRole = 'owner' | 'admin' | 'editor' | 'author' | 'sender';

/** Roles stored on adminUser documents (the owner is virtual, id `owner`). */
export type AdminUserRole = Exclude<AdminRole, 'owner'>;

export const ROLE_LABELS: Record<AdminRole, string> = {
  owner: 'Sahip',
  admin: 'Yönetici',
  editor: 'Editör',
  author: 'Yazar',
  sender: 'Gönderici',
};

export const ADMIN_ROLES: readonly AdminRole[] = ['owner', 'admin', 'editor', 'author', 'sender'];
export const USER_ROLES: readonly AdminUserRole[] = ['admin', 'editor', 'author', 'sender'];

/** Id of the virtual env-password owner. */
export const OWNER_ID = 'owner';

export type Capability =
  | 'content.edit'
  | 'content.create'
  | 'content.publish'
  | 'content.unpublish'
  | 'content.trash'
  | 'content.reorder'
  | 'portfolio.manage'
  | 'selected.manage'
  | 'pages.edit'
  | 'seo.edit'
  | 'assets.edit'
  | 'media.view'
  | 'media.upload'
  | 'media.edit'
  | 'media.delete'
  | 'revisions.view'
  | 'revisions.restore'
  | 'schedule.view'
  | 'schedule.manage'
  | 'trash.view'
  | 'trash.restore'
  | 'trash.purge'
  | 'messages.view'
  | 'messages.manage'
  | 'messages.delete'
  | 'activity.view'
  | 'users.manage'
  | 'preview.share'
  | 'media.replace'
  | 'redirects.manage'
  | 'health.view'
  | 'cache.purge'
  | 'backup.export'
  | 'messages.export'
  | 'backup.full'
  | 'social.view'
  | 'social.edit'
  | 'social.publish'
  | 'social.accounts'
  | 'transfer.send'
  | 'transfer.manage';

/** Employees who only send files (/transfer): no content, no media, no dashboard. */
const SENDER_CAPS: readonly Capability[] = ['transfer.send'];

/** Author and up. `revisions.restore` writes the draft only. */
const AUTHOR_CAPS: readonly Capability[] = [
  ...SENDER_CAPS,
  'content.edit',
  'content.create',
  'media.view',
  'media.upload',
  'media.edit',
  'revisions.view',
  'revisions.restore',
  'social.view',
  'social.edit',
];

/** Editor and up. */
const EDITOR_CAPS: readonly Capability[] = [
  ...AUTHOR_CAPS,
  'content.publish',
  'content.unpublish',
  'content.trash',
  'content.reorder',
  'portfolio.manage',
  'selected.manage',
  'pages.edit',
  'seo.edit',
  'assets.edit',
  'media.delete',
  'schedule.view',
  'schedule.manage',
  'trash.view',
  'trash.restore',
  'messages.view',
  'messages.manage',
  'preview.share',
  'media.replace',
  'social.publish',
];

/** Admin and owner. */
const ADMIN_CAPS: readonly Capability[] = [
  ...EDITOR_CAPS,
  'trash.purge',
  'messages.delete',
  'activity.view',
  'users.manage',
  'redirects.manage',
  'health.view',
  'cache.purge',
  'backup.export',
  'messages.export',
  'social.accounts',
  'transfer.manage',
];

/** Owner only: `backup.full` includes the private `admin.*` documents (password hashes, logs). */
const OWNER_CAPS: readonly Capability[] = [...ADMIN_CAPS, 'backup.full'];

export const ALL_CAPABILITIES: readonly Capability[] = OWNER_CAPS;

const MATRIX: Record<AdminRole, ReadonlySet<Capability>> = {
  owner: new Set(OWNER_CAPS),
  admin: new Set(ADMIN_CAPS),
  editor: new Set(EDITOR_CAPS),
  author: new Set(AUTHOR_CAPS),
  sender: new Set(SENDER_CAPS),
};

export function isAdminRole(value: unknown): value is AdminRole {
  return typeof value === 'string' && (ADMIN_ROLES as readonly string[]).includes(value);
}

export function isUserRole(value: unknown): value is AdminUserRole {
  return typeof value === 'string' && (USER_ROLES as readonly string[]).includes(value);
}

export function can(role: AdminRole, cap: Capability): boolean {
  return MATRIX[role]?.has(cap) ?? false;
}

export function capabilitiesFor(role: AdminRole): Capability[] {
  return ALL_CAPABILITIES.filter((cap) => can(role, cap));
}

/* ── User management rules ─────────────────────────────────────────────── */

export type UserManageAction = 'edit' | 'role' | 'disable' | 'delete' | 'password' | 'sessions' | '2fa';

interface Party {
  id: string;
  role: AdminRole;
}

/**
 * May `actor` perform `action` on `target`? The owner can never be managed;
 * nobody changes their own role, disables or deletes themselves; only the
 * owner manages `admin`-role users; admins manage every other role.
 */
export function canManageUser(actor: Party, target: Party, action: UserManageAction = 'edit'): boolean {
  if (target.role === 'owner' || target.id === OWNER_ID) return false;
  if (!can(actor.role, 'users.manage')) return false;
  if (actor.id === target.id && (action === 'role' || action === 'disable' || action === 'delete')) return false;
  if (target.role === 'admin' && actor.role !== 'owner') return false;
  return true;
}

/** Roles `actor` may give to a user it creates or edits. */
export function assignableRoles(actorRole: AdminRole): AdminUserRole[] {
  if (actorRole === 'owner') return ['admin', 'editor', 'author', 'sender'];
  if (actorRole === 'admin') return ['editor', 'author', 'sender'];
  return [];
}
