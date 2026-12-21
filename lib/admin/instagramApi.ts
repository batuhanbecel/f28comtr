import 'server-only';

import { InstagramError, describeGraphError } from './instagramErrors';

export { InstagramError };

/**
 * Instagram API with Instagram Login (graph.instagram.com): plain HTTP calls.
 * Accounts and their tokens live in lib/admin/socialAccounts.ts; nothing here
 * reads Sanity. Tokens are passed in, never logged and never returned.
 */

export const DEFAULT_API_VERSION = 'v27.0';
const HOST = 'https://graph.instagram.com';
const TIMEOUT_MS = 20_000;

/** media_publish may have gone through even though we got no answer (timeout, network, 5xx). */
export class MaybePublishedError extends InstagramError {
  constructor() {
    super('Instagram yanıt vermedi; paylaşım gitmiş olabilir.');
    this.name = 'MaybePublishedError';
  }
}

export interface InstagramAccount {
  /** Panel id (`admin.igaccount.<uuid>`). */
  id: string;
  token: string;
  userId: string;
  username?: string;
}

export function apiVersion(env: Record<string, string | undefined> = process.env): string {
  const v = env.INSTAGRAM_API_VERSION?.trim();
  return v && /^v\d{1,3}\.\d$/.test(v) ? v : DEFAULT_API_VERSION;
}

class TransportError extends InstagramError {}

async function graph<T>(
  path: string,
  token: string,
  opts: { method?: 'GET' | 'POST'; params?: Record<string, string>; versioned?: boolean } = {},
): Promise<T> {
  const method = opts.method ?? 'GET';
  const prefix = opts.versioned === false ? HOST : `${HOST}/${apiVersion()}`;
  const url = new URL(`${prefix}/${path}`);
  const params = new URLSearchParams({ ...(opts.params ?? {}), access_token: token });
  let res: Response;
  try {
    if (method === 'GET') {
      url.search = params.toString();
      res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) });
    } else {
      res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params.toString(),
        cache: 'no-store',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    }
  } catch {
    throw new TransportError('Instagram’a ulaşılamadı (zaman aşımı ya da ağ hatası).');
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    // keep null
  }
  if (res.status >= 500 && !(body as { error?: unknown } | null)?.error) {
    throw new TransportError(`Instagram sunucu hatası (HTTP ${res.status}).`);
  }
  if (!res.ok || (body as { error?: unknown } | null)?.error) throw describeGraphError(body, res.status);
  return body as T;
}

/* ── account / token ─────────────────────────────────────────────────────── */

/** Who a token belongs to (`/me`). Throws a Turkish InstagramError for a bad token. */
export async function lookupToken(token: string): Promise<{ userId: string; username?: string }> {
  const me = await graph<{ user_id?: string | number; id?: string; username?: string }>('me', token, {
    params: { fields: 'user_id,username' },
  });
  const userId = String(me.user_id ?? me.id ?? '');
  if (!userId) throw new InstagramError('Instagram hesap kimliği okunamadı.');
  return { userId, ...(me.username ? { username: me.username } : {}) };
}

/** New long-lived token (60 days). Meta: the old one must be at least 24 h old. */
export async function refreshToken(token: string): Promise<{ token: string; expiresInSec: number }> {
  const res = await graph<{ access_token?: string; expires_in?: number }>('refresh_access_token', token, {
    params: { grant_type: 'ig_refresh_token' },
    versioned: false,
  });
  if (!res.access_token) throw new InstagramError('Instagram yeni anahtar döndürmedi.');
  const expiresInSec = typeof res.expires_in === 'number' && res.expires_in > 0 ? res.expires_in : 60 * 86_400;
  return { token: res.access_token, expiresInSec };
}

/* ── containers ──────────────────────────────────────────────────────────── */

export type ContainerStatus = 'EXPIRED' | 'ERROR' | 'FINISHED' | 'IN_PROGRESS' | 'PUBLISHED';

async function createContainer(account: InstagramAccount, params: Record<string, string>): Promise<string> {
  const res = await graph<{ id?: string }>(`${account.userId}/media`, account.token, { method: 'POST', params });
  if (!res.id) throw new InstagramError('Instagram medya kabı oluşturulamadı.');
  return res.id;
}

/** user_tags JSON: coordinates only on feed images (stories and videos take usernames). */
export function userTagsParam(usernames: string[], withCoords: boolean): string {
  return JSON.stringify(
    usernames.map((username, i) => (withCoords ? { username, x: 0.5, y: Math.min(0.95, 0.5 + i * 0.05) } : { username })),
  );
}

export function createImageContainer(
  account: InstagramAccount,
  input: { imageUrl: string; story?: boolean; caption?: string; carouselItem?: boolean; userTags?: string[] },
): Promise<string> {
  const params: Record<string, string> = { image_url: input.imageUrl };
  if (input.story) params.media_type = 'STORIES';
  if (input.caption) params.caption = input.caption;
  if (input.carouselItem) params.is_carousel_item = 'true';
  if (input.userTags?.length) params.user_tags = userTagsParam(input.userTags, !input.story);
  return createContainer(account, params);
}

export function createVideoContainer(
  account: InstagramAccount,
  input: {
    videoUrl: string;
    /** REELS (feed video), STORIES, or VIDEO for a carousel slide. */
    mediaType: 'REELS' | 'STORIES' | 'VIDEO';
    caption?: string;
    coverUrl?: string;
    thumbOffsetMs?: number;
    shareToFeed?: boolean;
    userTags?: string[];
  },
): Promise<string> {
  const params: Record<string, string> = { media_type: input.mediaType, video_url: input.videoUrl };
  if (input.mediaType === 'VIDEO') params.is_carousel_item = 'true';
  if (input.caption && input.mediaType === 'REELS') params.caption = input.caption;
  if (input.mediaType === 'REELS') {
    params.share_to_feed = input.shareToFeed === false ? 'false' : 'true';
    if (input.coverUrl) params.cover_url = input.coverUrl;
  }
  if (!input.coverUrl && typeof input.thumbOffsetMs === 'number' && input.thumbOffsetMs > 0) {
    params.thumb_offset = String(Math.round(input.thumbOffsetMs));
  }
  if (input.userTags?.length && input.mediaType !== 'VIDEO') params.user_tags = userTagsParam(input.userTags, false);
  return createContainer(account, params);
}

export function createCarouselContainer(account: InstagramAccount, children: string[], caption: string): Promise<string> {
  const params: Record<string, string> = { media_type: 'CAROUSEL', children: children.join(',') };
  if (caption) params.caption = caption;
  return createContainer(account, params);
}

export async function containerStatus(account: InstagramAccount, containerId: string): Promise<{ code: ContainerStatus; detail?: string }> {
  const res = await graph<{ status_code?: ContainerStatus; status?: string }>(containerId, account.token, {
    params: { fields: 'status_code,status' },
  });
  return { code: res.status_code ?? 'IN_PROGRESS', ...(res.status ? { detail: String(res.status).slice(0, 200) } : {}) };
}

/**
 * Publish a FINISHED container. A transport failure here throws
 * MaybePublishedError: the post may be live, so it must never be retried
 * blindly (the next attempt re-reads the container status first).
 */
export async function publishContainer(account: InstagramAccount, containerId: string): Promise<string> {
  let res: { id?: string };
  try {
    res = await graph<{ id?: string }>(`${account.userId}/media_publish`, account.token, {
      method: 'POST',
      params: { creation_id: containerId },
    });
  } catch (err) {
    if (err instanceof TransportError) throw new MaybePublishedError();
    throw err;
  }
  if (!res.id) throw new MaybePublishedError();
  return res.id;
}

export async function mediaPermalink(account: InstagramAccount, mediaId: string): Promise<string | undefined> {
  try {
    const res = await graph<{ permalink?: string }>(mediaId, account.token, { params: { fields: 'permalink' } });
    return typeof res.permalink === 'string' && res.permalink.startsWith('https://') ? res.permalink : undefined;
  } catch {
    return undefined;
  }
}
