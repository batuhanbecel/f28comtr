/** Activity page filters (pure, client-safe). */

export const PERIOD_DAYS = [7, 30, 90, 180] as const;
export type PeriodDays = (typeof PERIOD_DAYS)[number];

/** Most entries loaded for one view (listActivity caps at 2000). */
export const ACTIVITY_LIMIT = 2000;

export function parsePeriod(raw: string | null | undefined): PeriodDays {
  const n = Number(raw);
  return (PERIOD_DAYS as readonly number[]).includes(n) ? (n as PeriodDays) : 7;
}

/** Targets that no longer exist after these actions are shown without a link. */
const GONE_ACTIONS = new Set(['trash', 'purge', 'user_delete', 'media_delete', 'message_delete', 'bulk_trash']);

const LINKABLE_TYPES = new Set([
  'aiWork',
  'photographer',
  'productionProject',
  'aiPortfolioItem',
  'siteAssets',
  'seoOverride',
  'homeV2PageCopy',
  'productionPageCopy',
  'aiPoweredPageCopy',
  'contactPageCopy',
  'aboutPageCopy',
  'redirect',
  'adminUser',
  'adminMessage',
  'sanity.imageAsset',
]);

export function isLinkableTarget(e: { action: string; targetId?: string; targetType?: string }): boolean {
  return Boolean(e.targetId && e.targetType && LINKABLE_TYPES.has(e.targetType) && !GONE_ACTIONS.has(e.action));
}
