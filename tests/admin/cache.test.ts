// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const fetch = vi.fn();
vi.mock('@/lib/admin/client', () => ({ adminClient: () => ({ fetch }), hasWriteToken: () => true }));

const revalidatePath = vi.fn();
vi.mock('next/cache', () => ({ revalidatePath: (...a: unknown[]) => revalidatePath(...a) }));

import { collectPurgePaths, purgeSiteCache } from '@/lib/admin/cache';

beforeEach(() => {
  fetch.mockReset();
  revalidatePath.mockReset();
});

describe('collectPurgePaths', () => {
  it('always includes the home page and splits dynamic patterns', () => {
    expect(collectPurgePaths([])).toEqual({ pages: ['/'], patterns: [] });
    const plan = collectPurgePaths([
      { _type: 'photographer', slug: 'ayse' },
      { _type: 'aiWork', slug: 'x' },
      { _type: 'aiWork', slug: 'y' },
      { _type: 'seoOverride', pageKey: 'contact' },
      { _type: 'unknownType' },
    ]);
    expect(plan.pages).toEqual(['/', '/about', '/ai-powered', '/ayse', '/contact', '/portfolios']);
    expect(plan.patterns).toEqual(['/ai-powered/works/[slug]']);
  });

  it('skips malformed rows', () => {
    expect(collectPurgePaths([null as never, { _type: 5 } as never])).toEqual({ pages: ['/'], patterns: [] });
  });
});

describe('purgeSiteCache', () => {
  it('revalidates the root layout and every path, reading published docs only', async () => {
    fetch.mockResolvedValue([
      { _type: 'productionProject', slug: 'a', pageKey: null },
      { _type: 'contactPageCopy', slug: null, pageKey: null },
    ]);
    const r = await purgeSiteCache();
    const query = String(fetch.mock.calls[0][0]);
    expect(query).toContain('!(_id in path("drafts.**"))');
    expect(query).toContain('!(_id in path("admin.**"))');
    expect(query).toContain('!(_id in path("versions.**"))');
    expect(revalidatePath).toHaveBeenCalledWith('/', 'layout');
    expect(revalidatePath).toHaveBeenCalledWith('/production/works/[slug]', 'page');
    expect(revalidatePath).toHaveBeenCalledWith('/contact');
    expect(revalidatePath).toHaveBeenCalledWith('/production');
    expect(r.paths).toBe(4); // '/', '/contact', '/production' + one pattern
  });

  it('propagates read failures (the action turns them into a Turkish error)', async () => {
    fetch.mockRejectedValue(new Error('down'));
    await expect(purgeSiteCache()).rejects.toThrow('down');
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
