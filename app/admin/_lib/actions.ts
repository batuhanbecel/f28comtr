'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

import { logActivity } from '@/lib/admin/activity';
import { getAdminUser, requireAdmin } from '@/lib/admin/auth';
import { isSlugAvailable } from '@/lib/admin/docs';
import { searchContent } from '@/lib/admin/search';
import { ADMIN_COOKIE } from '@/lib/admin/session';
import type { SearchHit } from '@/lib/admin/types';

export async function logoutAction(): Promise<void> {
  // No requireAdmin: logging out must work even for a revoked session.
  const user = await getAdminUser();
  (await cookies()).delete({ name: ADMIN_COOKIE, path: '/' });
  if (user) logActivity(user, { action: 'logout' });
  redirect('/admin/login');
}

/** Any signed-in user (never logged). */
export async function paletteSearch(query: string): Promise<SearchHit[]> {
  await requireAdmin();
  if (typeof query !== 'string') return [];
  return searchContent(query);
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
