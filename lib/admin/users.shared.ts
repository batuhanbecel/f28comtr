/**
 * Client-safe user-management types and validation for /admin/users.
 * Never add secrets here: UserRow is everything a client ever sees of an
 * adminUser document (no passwordHash, tokenVersion or failedLogins).
 */

import { isUserRole, type AdminUserRole } from './permissions';

export interface UserRow {
  id: string;
  name: string;
  email: string;
  role: AdminUserRole;
  disabled: boolean;
  locked: boolean;
  /** Two-factor authentication is on (never the secret or the recovery codes). */
  twoFactor: boolean;
  lastLoginAt?: string;
  createdAt: string;
}

/** The exact keys a UserRow may carry (tests assert nothing else leaks). */
export const USER_ROW_KEYS = ['id', 'name', 'email', 'role', 'disabled', 'locked', 'twoFactor', 'lastLoginAt', 'createdAt'] as const;

export const USER_FORM = {
  nameMax: 80,
  emailMax: 254,
  emailPattern: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
} as const;

export interface UserInput {
  name: string;
  email: string;
  role: AdminUserRole;
}

/** Role hints shown under the role picker. */
export const ROLE_HINTS: Record<AdminUserRole, string> = {
  admin: 'her şey + kullanıcılar',
  editor: 'tüm içerik, yayın, çöp, mesajlar',
  author: 'taslak hazırlar, yayınlayamaz',
  sender: 'yalnızca dosya transferi gönderir, içeriği göremez',
};

export type UserState = 'active' | 'disabled' | 'locked';

export const USER_STATE_LABELS: Record<UserState, string> = {
  active: 'Aktif',
  disabled: 'Devre dışı',
  locked: 'Kilitli',
};

export function userState(row: Pick<UserRow, 'disabled' | 'locked'>): UserState {
  if (row.disabled) return 'disabled';
  if (row.locked) return 'locked';
  return 'active';
}

const CONTROL_RE = /[\u0000-\u001f\u007f]/g;
const HAS_CONTROL = /[\u0000-\u001f\u007f]/;

/** Trimmed display name with collapsed whitespace, or an error string. */
export function sanitizeName(raw: unknown): string | { error: string } {
  if (typeof raw !== 'string') return { error: 'Ad gerekli.' };
  const name = raw.replace(CONTROL_RE, ' ').replace(/\s+/g, ' ').trim();
  if (!name) return { error: 'Ad gerekli.' };
  if (name.length > USER_FORM.nameMax) return { error: `Ad en fazla ${USER_FORM.nameMax} karakter olabilir.` };
  return name;
}

/** Lowercased, trimmed e-mail, or an error string. */
export function sanitizeEmail(raw: unknown): string | { error: string } {
  if (typeof raw !== 'string') return { error: 'Geçerli bir e-posta adresi girin.' };
  const email = raw.trim().toLowerCase();
  if (email.length > USER_FORM.emailMax) return { error: `E-posta en fazla ${USER_FORM.emailMax} karakter olabilir.` };
  if (!USER_FORM.emailPattern.test(email) || HAS_CONTROL.test(email)) return { error: 'Geçerli bir e-posta adresi girin.' };
  return email;
}

/**
 * Validates the user form. Returns the clean input, or a Turkish error
 * string. Whether the actor may give this role is checked separately.
 */
export function sanitizeUserInput(raw: unknown): UserInput | string {
  if (!raw || typeof raw !== 'object') return 'Geçersiz form.';
  const r = raw as Record<string, unknown>;
  const name = sanitizeName(r.name);
  if (typeof name !== 'string') return name.error;
  const email = sanitizeEmail(r.email);
  if (typeof email !== 'string') return email.error;
  if (!isUserRole(r.role)) return 'Geçersiz rol.';
  return { name, email, role: r.role };
}
