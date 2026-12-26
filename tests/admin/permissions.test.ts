import { describe, expect, it } from 'vitest';

import {
  ADMIN_ROLES,
  ALL_CAPABILITIES,
  assignableRoles,
  can,
  canManageUser,
  capabilitiesFor,
  isAdminRole,
  isUserRole,
  type AdminRole,
  type Capability,
} from '@/lib/admin/permissions';

const AUTHOR: Capability[] = [
  'content.edit',
  'content.create',
  'media.view',
  'media.upload',
  'media.edit',
  'revisions.view',
  'revisions.restore',
  'social.view',
  'social.edit',
  'transfer.send',
];
const EDITOR_ONLY: Capability[] = [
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
const ADMIN_ONLY: Capability[] = [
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
const OWNER_ONLY: Capability[] = ['backup.full'];

const EXPECTED: Record<AdminRole, Set<Capability>> = {
  owner: new Set([...AUTHOR, ...EDITOR_ONLY, ...ADMIN_ONLY, ...OWNER_ONLY]),
  admin: new Set([...AUTHOR, ...EDITOR_ONLY, ...ADMIN_ONLY]),
  editor: new Set([...AUTHOR, ...EDITOR_ONLY]),
  author: new Set(AUTHOR),
  sender: new Set(['transfer.send']),
};

describe('capability matrix', () => {
  it('covers all 41 capabilities exactly once', () => {
    expect(ALL_CAPABILITIES).toHaveLength(41);
    expect(new Set(ALL_CAPABILITIES).size).toBe(41);
    expect(new Set([...AUTHOR, ...EDITOR_ONLY, ...ADMIN_ONLY, ...OWNER_ONLY])).toEqual(new Set(ALL_CAPABILITIES));
  });

  for (const role of ADMIN_ROLES) {
    for (const cap of [...AUTHOR, ...EDITOR_ONLY, ...ADMIN_ONLY, ...OWNER_ONLY]) {
      const expected = EXPECTED[role].has(cap);
      it(`${role} ${expected ? 'can' : 'cannot'} ${cap}`, () => {
        expect(can(role, cap)).toBe(expected);
      });
    }
  }

  it('capabilitiesFor matches can()', () => {
    for (const role of ADMIN_ROLES) {
      expect(new Set(capabilitiesFor(role))).toEqual(EXPECTED[role]);
    }
  });

  it('unknown roles have no capability', () => {
    expect(can('guest' as AdminRole, 'content.edit')).toBe(false);
  });

  it('validates role strings', () => {
    expect(isAdminRole('owner')).toBe(true);
    expect(isAdminRole('superuser')).toBe(false);
    expect(isUserRole('owner')).toBe(false);
    expect(isUserRole('editor')).toBe(true);
    expect(isUserRole(undefined)).toBe(false);
  });
});

describe('canManageUser', () => {
  const owner = { id: 'owner', role: 'owner' as const };
  const admin = { id: 'admin.user.a', role: 'admin' as const };
  const admin2 = { id: 'admin.user.b', role: 'admin' as const };
  const editor = { id: 'admin.user.c', role: 'editor' as const };
  const author = { id: 'admin.user.d', role: 'author' as const };

  it('never manages the owner', () => {
    for (const actor of [owner, admin, editor]) {
      for (const action of ['edit', 'role', 'disable', 'delete', 'password', 'sessions'] as const) {
        expect(canManageUser(actor, owner, action)).toBe(false);
      }
    }
    expect(canManageUser(owner, { id: 'owner', role: 'admin' })).toBe(false);
  });

  it('nobody changes their own role, disables or deletes themselves', () => {
    expect(canManageUser(admin, admin, 'role')).toBe(false);
    expect(canManageUser(admin, admin, 'disable')).toBe(false);
    expect(canManageUser(admin, admin, 'delete')).toBe(false);
  });

  it('only the owner manages admins', () => {
    expect(canManageUser(owner, admin, 'edit')).toBe(true);
    expect(canManageUser(owner, admin, 'role')).toBe(true);
    expect(canManageUser(owner, admin, 'delete')).toBe(true);
    expect(canManageUser(admin, admin2, 'edit')).toBe(false);
    expect(canManageUser(admin, admin2, 'disable')).toBe(false);
  });

  it('admins manage editors and authors', () => {
    expect(canManageUser(admin, editor, 'role')).toBe(true);
    expect(canManageUser(admin, author, 'delete')).toBe(true);
    expect(canManageUser(admin, author, 'password')).toBe(true);
  });

  it('editors and authors manage nobody', () => {
    expect(canManageUser(editor, author, 'edit')).toBe(false);
    expect(canManageUser(author, author, 'edit')).toBe(false);
  });

  it('assignable roles', () => {
    expect(assignableRoles('owner')).toEqual(['admin', 'editor', 'author', 'sender']);
    expect(assignableRoles('admin')).toEqual(['editor', 'author', 'sender']);
    expect(assignableRoles('editor')).toEqual([]);
    expect(assignableRoles('author')).toEqual([]);
    expect(assignableRoles('sender')).toEqual([]);
  });
});
