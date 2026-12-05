/** Lexorank for a moved item, between its new neighbours (sanity/lib/lexorank). */

import { orderRankBetween } from '@/sanity/lib/lexorank';

export function rankAt<T>(list: T[], index: number, getRank: (item: T) => string | null | undefined): string {
  const before = index > 0 ? getRank(list[index - 1]) || null : null;
  const after = index < list.length - 1 ? getRank(list[index + 1]) || null : null;
  try {
    return orderRankBetween(before, after);
  } catch {
    // Malformed neighbour rank: fall back to one side.
    return orderRankBetween(before, null);
  }
}
