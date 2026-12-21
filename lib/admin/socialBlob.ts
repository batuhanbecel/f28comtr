import 'server-only';

import { del, list } from '@vercel/blob';

import { adminClient } from './client';
import { BLOB_VIDEO_URL_RE, VIDEO_PATH_PREFIX } from './social.shared';

/**
 * Videos for Instagram live in Vercel Blob under `instagram/` (the browser
 * uploads them directly; Vercel Functions cap request bodies at 4.5 MB).
 * Instagram only needs the file while it builds the container, so videos are
 * deleted once a post is published or removed, and the cron sweeps uploads
 * that no unpublished post uses any more.
 */

/** Uploads younger than this are never swept (the editor may not have saved yet). */
export const ORPHAN_GRACE_MS = 2 * 86_400_000;

export function isBlobConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(env.BLOB_READ_WRITE_TOKEN);
}

/** Delete our own video URLs; ignores anything else. Never throws. */
export async function deleteVideos(urls: string[]): Promise<void> {
  const ours = urls.filter((u) => BLOB_VIDEO_URL_RE.test(u));
  if (!ours.length || !isBlobConfigured()) return;
  try {
    await del(ours);
  } catch (err) {
    console.error('[admin/social] video delete failed', err instanceof Error ? err.message : 'unknown');
  }
}

/** Delete uploads older than the grace period that no unpublished post references. */
export async function purgeOrphanVideos(now: Date): Promise<number> {
  if (!isBlobConfigured()) return 0;
  const used = new Set(
    await adminClient().fetch<string[]>(
      `*[_type == "adminSocialPost" && _id in path("admin.social.*") && status != "published"].media[_type == "socialVideo"].url`,
    ),
  );
  const cutoff = now.getTime() - ORPHAN_GRACE_MS;
  const stale: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await list({ prefix: VIDEO_PATH_PREFIX, cursor, limit: 1000 });
    for (const b of page.blobs) {
      if (new Date(b.uploadedAt).getTime() < cutoff && !used.has(b.url)) stale.push(b.url);
    }
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  for (let i = 0; i < stale.length; i += 100) await del(stale.slice(i, i + 100));
  return stale.length;
}
