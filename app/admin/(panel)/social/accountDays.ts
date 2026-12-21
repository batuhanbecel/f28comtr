import type { SocialAccountRow } from '@/lib/admin/social.shared';

export type AccountWithDays = SocialAccountRow & { daysLeft?: number };

/** Server-side: whole days until each token expires (keeps Date.now out of client render). */
export function withDaysLeft(accounts: SocialAccountRow[], now: Date): AccountWithDays[] {
  return accounts.map((a) => {
    const t = a.expiresAt ? Date.parse(a.expiresAt) : NaN;
    return Number.isFinite(t) ? { ...a, daysLeft: Math.floor((t - now.getTime()) / 86_400_000) } : a;
  });
}
