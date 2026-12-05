import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/admin/client', () => ({ adminClient: () => ({}) }));
vi.mock('next/server', () => ({ after: (fn: () => unknown) => void fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

import { mergePortfolioRows } from '@/lib/admin/aiPortfolio';

describe('mergePortfolioRows', () => {
  it('merges draft and published rows per id, prefers the draft, sets status and sorts by orderRank', () => {
    const items = mergePortfolioRows([
      { _id: 'p-2', assetRef: 'image-b-1x1-jpg', orderRank: '0|b' },
      { _id: 'drafts.p-2', assetRef: 'image-b2-1x1-jpg', orderRank: '0|b', tagIds: ['t1', null as unknown as string] },
      { _id: 'drafts.p-3', assetRef: 'image-c-1x1-jpg', orderRank: '0|a' },
      { _id: 'p-1', assetRef: 'image-a-1x1-jpg', orderRank: '0|c' },
      { _id: 'p-4', orderRank: '0|d' },
    ]);
    expect(items.map((i) => [i._id, i.assetRef, i.status])).toEqual([
      ['p-3', 'image-c-1x1-jpg', 'draft'],
      ['p-2', 'image-b2-1x1-jpg', 'changed'],
      ['p-1', 'image-a-1x1-jpg', 'published'],
    ]);
    expect(items[1].tagIds).toEqual(['t1']);
  });
});
