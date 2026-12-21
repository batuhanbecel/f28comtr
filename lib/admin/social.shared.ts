/**
 * Client-safe pieces of the Instagram module (/admin/social): types, labels,
 * validation and the Sanity CDN → Instagram image URL builder.
 */

import { assetDimensions, assetUrl } from './image';
import type { AdminImage } from './types';

/** image = single photo post, reel = feed video, carousel = 2–20 photos/videos, story = one photo or video. */
export type SocialKind = 'image' | 'reel' | 'carousel' | 'story';

/**
 * draft → scheduled → publishing → published | failed.
 * A story with a link sticker never goes through the API: at its time it
 * becomes `manual` (somebody shares it from the phone) and is then marked
 * published by hand.
 */
export type SocialStatus = 'draft' | 'scheduled' | 'publishing' | 'published' | 'failed' | 'manual';

export const KIND_LABELS: Record<SocialKind, string> = {
  image: 'Gönderi',
  reel: 'Reel',
  carousel: 'Carousel',
  story: 'Story',
};

export const SOCIAL_STATUS_LABELS: Record<SocialStatus, string> = {
  draft: 'Taslak',
  scheduled: 'Planlı',
  publishing: 'Yayınlanıyor',
  published: 'Yayında',
  failed: 'Başarısız',
  manual: 'Elle paylaşılacak',
};

export type SocialTab = 'draft' | 'scheduled' | 'manual' | 'published' | 'failed';
export const SOCIAL_TABS: { value: SocialTab; label: string }[] = [
  { value: 'scheduled', label: 'Planlı' },
  { value: 'manual', label: 'Elle paylaşılacak' },
  { value: 'draft', label: 'Taslak' },
  { value: 'published', label: 'Yayında' },
  { value: 'failed', label: 'Başarısız' },
];

/** `publishing` is shown with the scheduled items. */
export function socialTabOf(status: SocialStatus): SocialTab {
  return status === 'publishing' ? 'scheduled' : status;
}

/* ── limits (Meta docs, Content Publishing) ──────────────────────────────── */

export const CAPTION_MAX = 2200;
export const HASHTAG_MAX = 30;
export const MENTION_MAX = 20;
export const CAROUSEL_MIN = 2;
export const CAROUSEL_MAX = 20;
export const USER_TAG_MAX = 20;
/** Feed images must be between 4:5 and 1.91:1. */
export const FEED_RATIO_MIN = 4 / 5;
export const FEED_RATIO_MAX = 1.91;
export const FEED_MAX_WIDTH = 1440;
export const STORY_WIDTH = 1080;
export const STORY_HEIGHT = 1920;
export const SOCIAL_MIN_LEAD_MS = 2 * 60_000;
export const SOCIAL_MAX_LEAD_MS = 366 * 86_400_000;

const MB = 1024 * 1024;
/** Reels: MP4/MOV, 3 s – 15 min, 300 MB. Stories: 3–60 s, 100 MB. Carousel videos: not stated, reel limits used. */
export const VIDEO_LIMITS = {
  reel: { maxBytes: 300 * MB, minSec: 3, maxSec: 15 * 60 },
  story: { maxBytes: 100 * MB, minSec: 3, maxSec: 60 },
  carousel: { maxBytes: 300 * MB, minSec: 3, maxSec: 15 * 60 },
} as const;
export const VIDEO_MAX_BYTES = 300 * MB;
export const VIDEO_MIME_TYPES = ['video/mp4', 'video/quicktime'] as const;
/** Upload path prefix in Vercel Blob. */
export const VIDEO_PATH_PREFIX = 'instagram/';

/* ── media ───────────────────────────────────────────────────────────────── */

/** A video uploaded to Vercel Blob (public URL Instagram fetches). */
export interface SocialVideo {
  _type: 'socialVideo';
  _key: string;
  url: string;
  filename: string;
  size: number;
  mimeType: string;
  /** Seconds, read in the browser before upload (absent when the browser could not tell). */
  duration?: number;
  width?: number;
  height?: number;
}

export type SocialMedia = AdminImage | SocialVideo;

export const isVideo = (m: SocialMedia): m is SocialVideo => m._type === 'socialVideo';
export const isImage = (m: SocialMedia): m is AdminImage => m._type === 'image';

export interface SocialAccountRow {
  id: string;
  userId: string;
  username?: string;
  expiresAt?: string;
  refreshedAt?: string;
  lastError?: string;
}

export function accountLabel(a: Pick<SocialAccountRow, 'username' | 'userId'> | undefined | null): string {
  if (!a) return '—';
  return a.username ? `@${a.username}` : a.userId;
}

/* ── input ───────────────────────────────────────────────────────────────── */

export interface SocialInput {
  /** Connected account (`admin.igaccount.<uuid>`); '' until one is picked. */
  accountId: string;
  kind: SocialKind;
  media: SocialMedia[];
  caption: string;
  /** Instagram usernames without '@'. */
  userTags: string[];
  /** Reel: optional cover image (sent as a 9:16 JPEG). */
  cover: AdminImage | null;
  /** Reel: cover frame in seconds when there is no cover image. */
  coverSecond: number | null;
  /** Reel: also show in the main feed (default true). */
  shareToFeed: boolean;
  /** Story only: the post needs a link sticker, so it is shared by hand. */
  linkSticker: boolean;
  linkUrl: string;
}

export interface SocialRow extends SocialInput {
  id: string;
  status: SocialStatus;
  runAt?: string;
  createdByName: string;
  createdAt?: string;
  updatedAt?: string;
  publishedAt?: string;
  permalink?: string;
  error?: string;
  /** The last publish attempt got no answer; the post may be live. */
  maybePublished?: boolean;
}

const USERNAME_RE = /^[a-z0-9._]{1,30}$/;
const ASSET_RE = /^image-[a-f0-9]+-\d+x\d+-[a-z0-9]+$/i;
const KEY_RE = /^[A-Za-z0-9_-]{1,40}$/;
const ACCOUNT_RE = /^admin\.igaccount\.[A-Za-z0-9-]{1,64}$/;
/** Public Vercel Blob URL under instagram/. */
export const BLOB_VIDEO_URL_RE = /^https:\/\/[a-z0-9]+\.public\.blob\.vercel-storage\.com\/instagram\/[A-Za-z0-9._%-]{1,200}$/;

export function isSocialKind(v: unknown): v is SocialKind {
  return v === 'image' || v === 'reel' || v === 'carousel' || v === 'story';
}

/** '@F28.Production ' → 'f28.production'; null when it cannot be a username. */
export function normalizeUsername(raw: string): string | null {
  const v = raw.trim().replace(/^@+/, '').toLowerCase();
  return USERNAME_RE.test(v) && !v.startsWith('.') && !v.endsWith('.') ? v : null;
}

export function countHashtags(caption: string): number {
  return caption.match(/(^|[^\p{L}\p{N}_])#[\p{L}\p{N}_]+/gu)?.length ?? 0;
}

export function countMentions(caption: string): number {
  return caption.match(/(^|[^\p{L}\p{N}_.])@[A-Za-z0-9._]+/gu)?.length ?? 0;
}

export function isHttpUrl(v: string): boolean {
  try {
    const u = new URL(v);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

const num = (v: unknown, max: number): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? v : undefined;

export function cleanImage(v: unknown): AdminImage | null {
  if (!v || typeof v !== 'object') return null;
  const img = v as Partial<AdminImage>;
  const ref = img.asset?._ref;
  if (img._type !== 'image' || typeof ref !== 'string' || !ASSET_RE.test(ref)) return null;
  if (typeof img._key !== 'string' || !KEY_RE.test(img._key)) return null;
  const out: AdminImage = { _type: 'image', _key: img._key, asset: { _type: 'reference', _ref: ref } };
  const h = img.hotspot;
  if (h && [h.x, h.y, h.width, h.height].every((n) => typeof n === 'number' && Number.isFinite(n))) {
    out.hotspot = { x: h.x, y: h.y, width: h.width, height: h.height };
  }
  const c = img.crop;
  if (c && [c.top, c.bottom, c.left, c.right].every((n) => typeof n === 'number' && n >= 0 && n < 1)) {
    out.crop = { top: c.top, bottom: c.bottom, left: c.left, right: c.right };
  }
  if (typeof img.alt === 'string' && img.alt.trim()) out.alt = img.alt.trim().slice(0, 300);
  return out;
}

export function cleanVideo(v: unknown): SocialVideo | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  if (r._type !== 'socialVideo' || typeof r._key !== 'string' || !KEY_RE.test(r._key)) return null;
  if (typeof r.url !== 'string' || !BLOB_VIDEO_URL_RE.test(r.url)) return null;
  const mimeType = typeof r.mimeType === 'string' && (VIDEO_MIME_TYPES as readonly string[]).includes(r.mimeType) ? r.mimeType : null;
  const size = num(r.size, 5 * 1024 * MB);
  if (!mimeType || size === undefined) return null;
  const duration = num(r.duration, 24 * 3600);
  const width = num(r.width, 20_000);
  const height = num(r.height, 20_000);
  return {
    _type: 'socialVideo',
    _key: r._key,
    url: r.url,
    filename: typeof r.filename === 'string' ? r.filename.slice(0, 200) : 'video',
    size,
    mimeType,
    ...(duration !== undefined ? { duration } : {}),
    ...(width ? { width } : {}),
    ...(height ? { height } : {}),
  };
}

function cleanMedia(v: unknown): SocialMedia | null {
  return cleanImage(v) ?? cleanVideo(v);
}

/** Whitelist client input. Never throws; validation is separate. */
export function sanitizeSocialInput(raw: unknown): SocialInput {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const kind = isSocialKind(r.kind) ? r.kind : 'image';
  // Older drafts stored photos under `images`.
  const source = Array.isArray(r.media) ? r.media : Array.isArray(r.images) ? r.images : [];
  const media = source
    .map(cleanMedia)
    .filter((m): m is SocialMedia => m !== null)
    .slice(0, CAROUSEL_MAX);
  const tags = Array.isArray(r.userTags) ? r.userTags : [];
  const userTags = [
    ...new Set(tags.map((t) => (typeof t === 'string' ? normalizeUsername(t) : null)).filter((t): t is string => t !== null)),
  ].slice(0, USER_TAG_MAX);
  const linkSticker = kind === 'story' && r.linkSticker === true;
  const coverSecond = num(r.coverSecond, 15 * 60);
  return {
    accountId: typeof r.accountId === 'string' && ACCOUNT_RE.test(r.accountId) ? r.accountId : '',
    kind,
    media,
    caption: kind === 'story' ? '' : typeof r.caption === 'string' ? r.caption.slice(0, CAPTION_MAX + 200) : '',
    userTags,
    cover: kind === 'reel' ? cleanImage(r.cover) : null,
    coverSecond: kind === 'reel' ? (coverSecond ?? null) : null,
    shareToFeed: kind === 'reel' ? r.shareToFeed !== false : true,
    linkSticker,
    linkUrl: linkSticker && typeof r.linkUrl === 'string' ? r.linkUrl.trim().slice(0, 500) : '',
  };
}

export function mediaLimits(kind: SocialKind): { min: number; max: number; images: boolean; videos: boolean } {
  switch (kind) {
    case 'carousel':
      return { min: CAROUSEL_MIN, max: CAROUSEL_MAX, images: true, videos: true };
    case 'reel':
      return { min: 1, max: 1, images: false, videos: true };
    case 'story':
      return { min: 1, max: 1, images: true, videos: true };
    default:
      return { min: 1, max: 1, images: true, videos: false };
  }
}

const mb = (n: number) => `${Math.round(n / MB)} MB`;
const dur = (s: number) => (s > 60 ? `${Math.round(s / 60)} dk` : `${s} sn`);

/** Problems with one video for a given kind (size, length, type). */
export function videoProblems(v: SocialVideo, kind: SocialKind): string[] {
  const limits = kind === 'story' ? VIDEO_LIMITS.story : kind === 'carousel' ? VIDEO_LIMITS.carousel : VIDEO_LIMITS.reel;
  const out: string[] = [];
  if (v.size > limits.maxBytes) out.push(`${v.filename}: en fazla ${mb(limits.maxBytes)} olabilir.`);
  if (typeof v.duration === 'number') {
    if (v.duration < limits.minSec) out.push(`${v.filename}: en az ${limits.minSec} saniye olmalı.`);
    if (v.duration > limits.maxSec + 0.5) out.push(`${v.filename}: en fazla ${dur(limits.maxSec)} olabilir.`);
  }
  return out;
}

/** Problems that block scheduling or publishing (Turkish, one per issue). Drafts may be incomplete. */
export function socialProblems(input: SocialInput): string[] {
  const out: string[] = [];
  if (!input.accountId) out.push('Bir Instagram hesabı seçin.');
  const limits = mediaLimits(input.kind);
  const videos = input.media.filter(isVideo);
  const images = input.media.filter(isImage);
  if (!limits.videos && videos.length) out.push(`${KIND_LABELS[input.kind]} video içeremez; Reel seçin.`);
  if (!limits.images && images.length) out.push('Reel yalnızca video içerir.');
  if (input.media.length < limits.min) {
    out.push(
      input.kind === 'carousel'
        ? `Carousel için en az ${CAROUSEL_MIN} görsel ya da video seçin.`
        : input.kind === 'reel'
          ? 'Bir video yükleyin.'
          : input.kind === 'story'
            ? 'Bir görsel ya da video seçin.'
            : 'Bir görsel seçin.',
    );
  }
  if (input.media.length > limits.max) {
    out.push(input.kind === 'carousel' ? `Carousel en fazla ${CAROUSEL_MAX} öğe alır.` : 'Yalnızca bir öğe seçin.');
  }
  for (const v of videos) out.push(...videoProblems(v, input.kind));
  if (input.caption.length > CAPTION_MAX) out.push(`Açıklama en fazla ${CAPTION_MAX} karakter olabilir.`);
  if (countHashtags(input.caption) > HASHTAG_MAX) out.push(`Açıklamada en fazla ${HASHTAG_MAX} hashtag olabilir.`);
  if (countMentions(input.caption) > MENTION_MAX) out.push(`Açıklamada en fazla ${MENTION_MAX} @ etiketi olabilir.`);
  if (input.linkSticker && !isHttpUrl(input.linkUrl)) out.push('Link sticker için geçerli bir bağlantı girin (https://…).');
  return out;
}

export function validateSocialRunAt(iso: unknown, now: Date): string | null {
  const t = typeof iso === 'string' ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return 'Geçerli bir tarih ve saat seçin.';
  if (t < now.getTime() + SOCIAL_MIN_LEAD_MS) return 'Zaman en az 2 dakika sonrası olmalı.';
  if (t > now.getTime() + SOCIAL_MAX_LEAD_MS) return 'Zaman en fazla 1 yıl sonrası olabilir.';
  return null;
}

/** Statuses whose content may still be edited. */
export function isEditableStatus(status: SocialStatus): boolean {
  return status === 'draft' || status === 'scheduled' || status === 'failed' || status === 'manual';
}

/* ── image URLs ──────────────────────────────────────────────────────────── */

/** Width / height of the image after its Studio crop (null when the ref has no size). */
export function croppedSize(img: AdminImage): { width: number; height: number } | null {
  const dims = assetDimensions(img.asset._ref);
  if (!dims) return null;
  const c = img.crop;
  const w = c ? dims.width * (1 - c.left - c.right) : dims.width;
  const h = c ? dims.height * (1 - c.top - c.bottom) : dims.height;
  return w > 0 && h > 0 ? { width: Math.round(w), height: Math.round(h) } : null;
}

/** Aspect ratio of an item, clamped to Instagram's feed range (4:5 … 1.91:1). */
export function feedRatio(item: SocialMedia): number {
  let r = 1;
  if (isImage(item)) {
    const size = croppedSize(item);
    if (size) r = size.width / size.height;
  } else if (item.width && item.height) {
    r = item.width / item.height;
  }
  return Math.min(FEED_RATIO_MAX, Math.max(FEED_RATIO_MIN, r));
}

const round = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Sanity CDN URL Instagram can fetch: JPEG, Studio crop as `rect`, hotspot as
 * focal point, and the target size (story/cover 1080×1920; feed ≤1440 wide in
 * the given ratio, which for carousels is the first item's ratio).
 */
export function instagramImageUrl(img: AdminImage, target: 'story' | 'feed', ratio?: number): string | null {
  const base = assetUrl(img.asset._ref);
  const dims = assetDimensions(img.asset._ref);
  if (!base || !dims) return null;
  const params = new URLSearchParams();
  const c = img.crop;
  if (c && (c.top || c.bottom || c.left || c.right)) {
    const left = Math.round(dims.width * c.left);
    const top = Math.round(dims.height * c.top);
    const w = Math.round(dims.width * (1 - c.left - c.right));
    const h = Math.round(dims.height * (1 - c.top - c.bottom));
    if (w > 0 && h > 0) params.set('rect', `${left},${top},${w},${h}`);
  }
  const r = target === 'story' ? STORY_WIDTH / STORY_HEIGHT : (ratio ?? feedRatio(img));
  const width = target === 'story' ? STORY_WIDTH : FEED_MAX_WIDTH;
  params.set('w', String(width));
  params.set('h', String(Math.round(width / r)));
  params.set('fit', 'crop');
  if (img.hotspot) {
    params.set('crop', 'focalpoint');
    // Hotspot is relative to the whole image; Sanity's fp is relative to the rect.
    const cl = c?.left ?? 0;
    const ct = c?.top ?? 0;
    const cw = 1 - cl - (c?.right ?? 0);
    const ch = 1 - ct - (c?.bottom ?? 0);
    params.set('fp-x', String(round(Math.min(1, Math.max(0, (img.hotspot.x - cl) / cw)))));
    params.set('fp-y', String(round(Math.min(1, Math.max(0, (img.hotspot.y - ct) / ch)))));
  }
  params.set('fm', 'jpg');
  params.set('q', '90');
  return `${base}?${params.toString()}`;
}

/** First thumbnail-able image of a post (cover, else first photo). */
export function thumbImage(row: Pick<SocialInput, 'media' | 'cover'>): AdminImage | null {
  return row.cover ?? row.media.find(isImage) ?? null;
}

/** 'Story · Merhaba…' style label used in lists and the activity log. */
export function socialLabel(row: Pick<SocialInput, 'kind' | 'caption'>): string {
  const text = row.caption.replace(/\s+/g, ' ').trim();
  const head = text ? (text.length > 60 ? `${text.slice(0, 59)}…` : text) : '(açıklamasız)';
  return `${KIND_LABELS[row.kind]} · ${head}`;
}
