'use server';

import { cookies, draftMode } from 'next/headers';
import { redirect } from 'next/navigation';

import { logActivity } from '@/lib/admin/activity';
import { getAdminUser, requireAdmin } from '@/lib/admin/auth';
import { isSlugAvailable } from '@/lib/admin/docs';
import { searchPalette } from '@/lib/admin/paletteSearch';
import { ADMIN_COOKIE, PANEL_PREVIEW_COOKIE } from '@/lib/admin/session';
import type { SearchHit } from '@/lib/admin/types';

export async function logoutAction(): Promise<void> {
  // No requireAdmin: logging out must work even for a revoked session.
  const user = await getAdminUser();
  const jar = await cookies();
  jar.delete({ name: ADMIN_COOKIE, path: '/' });
  // Draft mode from the panel's "Önizle" ends with the session.
  jar.delete({ name: PANEL_PREVIEW_COOKIE, path: '/' });
  (await draftMode()).disable();
  if (user) logActivity(user, { action: 'logout' });
  redirect('/admin/login');
}

/**
 * Any signed-in user (never logged). Every source is gated by the user's
 * capability on the server: content (content.edit), messages (messages.view),
 * media (media.view), SEO (seo.edit), users (users.manage), redirects (redirects.manage).
 */
export async function paletteSearch(query: string): Promise<SearchHit[]> {
  const user = await requireAdmin();
  if (typeof query !== 'string') return [];
  return searchPalette(query.slice(0, 64), user);
}

const SLUG_TYPES = new Set(['aiWork', 'productionProject', 'photographer']);
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ID_RE = /^[A-Za-z0-9._-]{1,128}$/;

/** Shared uniqueness check for SlugField (type whitelisted). */
export async function checkSlugAvailable(type: string, slug: string, id: string): Promise<boolean> {
  await requireAdmin();
  if (!SLUG_TYPES.has(type) || typeof slug !== 'string' || !SLUG_RE.test(slug) || slug.length > 96) return false;
  if (typeof id !== 'string' || !ID_RE.test(id)) return false;
  return isSlugAvailable(type, slug, id);
}
