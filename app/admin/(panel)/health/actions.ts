'use server';

import { logActivity } from '@/lib/admin/activity';
import { assertCan, FORBIDDEN_MESSAGE, PASSWORD_PENDING_MESSAGE, requireAdmin } from '@/lib/admin/auth';
import { purgeSiteCache } from '@/lib/admin/cache';

const KNOWN = new Set([FORBIDDEN_MESSAGE, PASSWORD_PENDING_MESSAGE]);

/** "Siteyi yenile": revalidates every public path (cache.purge). */
export async function purgeSiteCacheAction(): Promise<{ ok: true; paths: number } | { ok: false; error: string }> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'cache.purge');
    const { paths } = await purgeSiteCache();
    logActivity(user, { action: 'cache_purge', label: 'Siteyi yenile', detail: `${paths} sayfa yolu yenilendi` });
    return { ok: true, paths };
  } catch (e) {
    const text = e instanceof Error ? e.message : '';
    if (KNOWN.has(text)) return { ok: false, error: text };
    console.error('[admin/health] cache purge failed', text.slice(0, 160) || 'unknown');
    return { ok: false, error: 'Site yenilenemedi. Bağlantıyı kontrol edip tekrar deneyin.' };
  }
}
