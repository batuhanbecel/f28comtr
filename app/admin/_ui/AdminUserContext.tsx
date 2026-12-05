'use client';

import { createContext, useContext, useMemo, type ReactNode } from 'react';

import type { Capability } from '@/lib/admin/permissions';
import type { AdminUserPublic } from '@/lib/admin/types';

export type AdminUserApi = AdminUserPublic & { can: (cap: Capability) => boolean };

const AdminUserContext = createContext<AdminUserApi | null>(null);

/** Provided by AdminShell from the server-validated user. UI hint only — the server re-checks every action. */
export function AdminUserProvider({ user, children }: { user: AdminUserPublic; children: ReactNode }) {
  const value = useMemo<AdminUserApi>(() => {
    const caps = new Set(user.caps);
    return { ...user, can: (cap: Capability) => caps.has(cap) };
  }, [user]);
  return <AdminUserContext.Provider value={value}>{children}</AdminUserContext.Provider>;
}

/** Signed-in user + `can(cap)`. Must be used inside the panel shell. */
export function useAdminUser(): AdminUserApi {
  const ctx = useContext(AdminUserContext);
  if (!ctx) throw new Error('useAdminUser must be used inside <AdminShell>');
  return ctx;
}
