// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { makeClient } from './sanityMock';

const mock = makeClient();
vi.mock('@/lib/admin/client', () => ({ adminClient: () => mock.client, hasWriteToken: () => true }));

const logActivity = vi.fn();
vi.mock('@/lib/admin/activity', () => ({
  logActivity: (...a: unknown[]) => logActivity(...a),
  SYSTEM_ACTOR: { id: 'system', name: 'Zamanlayıcı' },
}));

const sendMail = vi.fn(async () => undefined);
vi.mock('@/lib/contactMail', () => ({ sendMail: (...a: unknown[]) => (sendMail as (...x: unknown[]) => Promise<void>)(...a) }));

const ACCOUNT = { id: 'admin.igaccount.one', token: 't', userId: '42', username: 'f28' };
const getPublishingAccount = vi.fn(async (): Promise<typeof ACCOUNT> => ACCOUNT);
vi.mock('@/lib/admin/socialAccounts', () => ({
  getPublishingAccount: (...a: unknown[]) => (getPublishingAccount as (...x: unknown[]) => unknown)(...a),
}));

const deleteVideos = vi.fn(async () => undefined);
vi.mock('@/lib/admin/socialBlob', () => ({ deleteVideos: (...a: unknown[]) => (deleteVideos as (...x: unknown[]) => unknown)(...a) }));

const { MaybePublishedError } = vi.hoisted(() => ({ MaybePublishedError: class MaybePublishedError extends Error {} }));
const api = {
  createImageContainer: vi.fn(async (): Promise<string> => 'c1'),
  createVideoContainer: vi.fn(async (): Promise<string> => 'v1'),
  createCarouselContainer: vi.fn(async (): Promise<string> => 'parent'),
  containerStatus: vi.fn(async (): Promise<{ code: string; detail?: string }> => ({ code: 'FINISHED' })),
  publishContainer: vi.fn(async (): Promise<string> => 'm1'),
  mediaPermalink: vi.fn(async (): Promise<string | undefined> => 'https://www.instagram.com/p/abc/'),
};
type Fn = (...x: unknown[]) => unknown;
vi.mock('@/lib/admin/instagramApi', () => ({
  MaybePublishedError,
  createImageContainer: (...a: unknown[]) => (api.createImageContainer as Fn)(...a),
  createVideoContainer: (...a: unknown[]) => (api.createVideoContainer as Fn)(...a),
  createCarouselContainer: (...a: unknown[]) => (api.createCarouselContainer as Fn)(...a),
  containerStatus: (...a: unknown[]) => (api.containerStatus as Fn)(...a),
  publishContainer: (...a: unknown[]) => (api.publishContainer as Fn)(...a),
  mediaPermalink: (...a: unknown[]) => (api.mediaPermalink as Fn)(...a),
}));

import { evaluateInstagram } from '@/lib/admin/health';
import { describeGraphError } from '@/lib/admin/instagramErrors';
import { MAYBE_PUBLISHED_MESSAGE, claimAndPublish, runDueSocial, timing } from '@/lib/admin/social';
import {
  countHashtags,
  countMentions,
  instagramImageUrl,
  normalizeUsername,
  sanitizeSocialInput,
  socialProblems,
  validateSocialRunAt,
  type SocialVideo,
} from '@/lib/admin/social.shared';
import type { AdminImage } from '@/lib/admin/types';

vi.mock('@/lib/admin/revisions', () => ({ historyFetch: vi.fn() }));

const NOW = new Date('2026-12-21T10:00:00.000Z');
const ACCOUNT_ID = 'admin.igaccount.one';
const VIDEO_URL = 'https://abc123.public.blob.vercel-storage.com/instagram/clip-Xy9.mp4';
const img = (ref = 'image-abc123-2000x3000-jpg', over: Partial<AdminImage> = {}): AdminImage => ({
  _type: 'image',
  _key: 'k1',
  asset: { _type: 'reference', _ref: ref },
  ...over,
});
const video = (over: Partial<SocialVideo> = {}): SocialVideo => ({
  _type: 'socialVideo',
  _key: 'v1',
  url: VIDEO_URL,
  filename: 'clip.mp4',
  size: 10 * 1024 * 1024,
  mimeType: 'video/mp4',
  duration: 12,
  width: 1080,
  height: 1920,
  ...over,
});
const post = (over: Record<string, unknown> = {}) => ({
  _id: 'admin.social.a',
  _rev: 'r1',
  _type: 'adminSocialPost',
  accountId: ACCOUNT_ID,
  kind: 'image',
  media: [img()],
  caption: 'Merhaba #f28',
  userTags: [],
  linkSticker: false,
  linkUrl: '',
  status: 'scheduled',
  runAt: '2026-12-21T09:00:00.000Z',
  label: 'Gönderi · Merhaba',
  ...over,
});
const sets = () => mock.patches.flatMap((p) => p.patch.ops.filter((op) => op[0] === 'set').map((op) => op[1] as Record<string, unknown>));

beforeEach(() => {
  timing.pollMs = 0;
  mock.client.fetch.mockReset();
  mock.patches.length = 0;
  logActivity.mockClear();
  sendMail.mockClear();
  deleteVideos.mockClear();
  getPublishingAccount.mockClear();
  for (const fn of Object.values(api)) fn.mockClear();
  api.containerStatus.mockResolvedValue({ code: 'FINISHED' });
});

describe('input', () => {
  it('whitelists fields and drops what a kind cannot have', () => {
    const out = sanitizeSocialInput({
      accountId: ACCOUNT_ID,
      kind: 'story',
      media: [img(), { asset: { _ref: 'nope' } }],
      caption: 'x',
      userTags: ['@F28.Production', 'bad name', 'f28.production'],
      cover: img(),
      coverSecond: 3,
      shareToFeed: false,
      linkSticker: true,
      linkUrl: ' https://f28.com.tr ',
      evil: 1,
    });
    expect(out).toEqual({
      accountId: ACCOUNT_ID,
      kind: 'story',
      media: [img()],
      caption: '',
      userTags: ['f28.production'],
      cover: null,
      coverSecond: null,
      shareToFeed: true,
      linkSticker: true,
      linkUrl: 'https://f28.com.tr',
    });
    expect(sanitizeSocialInput({ kind: 'image', linkSticker: true, linkUrl: 'x' })).toMatchObject({ linkSticker: false, linkUrl: '' });
  });

  it('reads the legacy `images` field and rejects foreign account ids', () => {
    expect(sanitizeSocialInput({ images: [img()], accountId: 'admin.user.x' })).toMatchObject({ media: [img()], accountId: '' });
  });

  it('accepts only our own Blob video URLs', () => {
    expect(sanitizeSocialInput({ kind: 'reel', media: [video()] }).media).toHaveLength(1);
    expect(sanitizeSocialInput({ kind: 'reel', media: [video({ url: 'https://evil.example/instagram/a.mp4' })] }).media).toHaveLength(0);
    expect(sanitizeSocialInput({ kind: 'reel', media: [video({ mimeType: 'video/webm' })] }).media).toHaveLength(0);
  });

  it('keeps reel options only on reels', () => {
    const reel = sanitizeSocialInput({ kind: 'reel', media: [video()], cover: img(), coverSecond: 2.5, shareToFeed: false });
    expect(reel).toMatchObject({ cover: img(), coverSecond: 2.5, shareToFeed: false });
  });

  it('normalizes usernames', () => {
    expect(normalizeUsername('@F28_x')).toBe('f28_x');
    expect(normalizeUsername('.dot')).toBeNull();
    expect(normalizeUsername('a b')).toBeNull();
  });

  it('counts hashtags and mentions', () => {
    expect(countHashtags('#a #b c#d #ç')).toBe(3);
    expect(countMentions('@a hi@b @c.d mail@x.com')).toBe(2);
  });

  it('reports blocking problems', () => {
    const p = (raw: Record<string, unknown>) => socialProblems(sanitizeSocialInput({ accountId: ACCOUNT_ID, ...raw }));
    expect(p({ kind: 'carousel', media: [img()] })).toEqual(['Carousel için en az 2 görsel ya da video seçin.']);
    expect(p({ kind: 'image', media: [] })).toEqual(['Bir görsel seçin.']);
    expect(socialProblems(sanitizeSocialInput({ kind: 'image', media: [img()] }))).toEqual(['Bir Instagram hesabı seçin.']);
    const tags = Array.from({ length: 31 }, (_, i) => `#t${i}`).join(' ');
    expect(p({ kind: 'image', media: [img()], caption: tags })).toEqual(['Açıklamada en fazla 30 hashtag olabilir.']);
    expect(p({ kind: 'story', media: [img()], linkSticker: true, linkUrl: 'javascript:x' })).toEqual([
      'Link sticker için geçerli bir bağlantı girin (https://…).',
    ]);
  });

  it('checks video kind, size and length', () => {
    const p = (raw: Record<string, unknown>) => socialProblems(sanitizeSocialInput({ accountId: ACCOUNT_ID, ...raw }));
    expect(p({ kind: 'image', media: [video()] })).toContain('Gönderi video içeremez; Reel seçin.');
    expect(p({ kind: 'reel', media: [img()] })).toContain('Reel yalnızca video içerir.');
    expect(p({ kind: 'reel', media: [video()] })).toEqual([]);
    expect(p({ kind: 'story', media: [video({ duration: 75 })] })).toEqual(['clip.mp4: en fazla 60 sn olabilir.']);
    expect(p({ kind: 'story', media: [video({ size: 150 * 1024 * 1024 })] })).toEqual(['clip.mp4: en fazla 100 MB olabilir.']);
    expect(p({ kind: 'reel', media: [video({ duration: 1 })] })).toEqual(['clip.mp4: en az 3 saniye olmalı.']);
    expect(p({ kind: 'carousel', media: [img(), video()] })).toEqual([]);
  });

  it('validates the time window', () => {
    expect(validateSocialRunAt(new Date(NOW.getTime() + 60_000).toISOString(), NOW)).not.toBeNull();
    expect(validateSocialRunAt(new Date(NOW.getTime() + 5 * 60_000).toISOString(), NOW)).toBeNull();
  });
});

describe('image urls', () => {
  it('stories are 1080×1920 JPEG', () => {
    const url = new URL(instagramImageUrl(img(), 'story')!);
    expect(url.pathname).toBe('/images/test-project/test/abc123-2000x3000.jpg');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ w: '1080', h: '1920', fit: 'crop', fm: 'jpg' });
  });

  it('clamps tall feed images to 4:5', () => {
    const url = new URL(instagramImageUrl(img(), 'feed')!);
    expect(url.searchParams.get('w')).toBe('1440');
    expect(url.searchParams.get('h')).toBe('1800');
  });

  it('applies the Studio crop and hotspot', () => {
    const url = new URL(
      instagramImageUrl(
        img('image-abc123-1000x1000-png', {
          crop: { top: 0, bottom: 0, left: 0.2, right: 0 },
          hotspot: { x: 0.6, y: 0.5, width: 0.2, height: 0.2 },
        }),
        'feed',
      )!,
    );
    expect(url.searchParams.get('rect')).toBe('200,0,800,1000');
    expect(url.searchParams.get('fp-x')).toBe('0.5');
    expect(url.searchParams.get('fm')).toBe('jpg');
  });
});

describe('claimAndPublish', () => {
  it('publishes an image post on the post’s account and records the permalink', async () => {
    const res = await claimAndPublish(post() as never, NOW);
    expect(res).toBe('published');
    expect(mock.patches[0].patch.ops[0]).toEqual(['ifRevisionId', 'r1']);
    expect(getPublishingAccount).toHaveBeenCalledWith(ACCOUNT_ID);
    expect(api.createImageContainer).toHaveBeenCalledWith(ACCOUNT, expect.objectContaining({ caption: 'Merhaba #f28' }));
    expect(api.publishContainer).toHaveBeenCalledWith(ACCOUNT, 'c1');
    expect(sets().at(-1)).toMatchObject({ status: 'published', mediaId: 'm1', permalink: 'https://www.instagram.com/p/abc/' });
    expect(logActivity).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'social_publish' }));
  });

  it('sends photo stories as story containers', async () => {
    await claimAndPublish(post({ kind: 'story', caption: '', userTags: ['f28'] }) as never, NOW);
    expect(api.createImageContainer).toHaveBeenCalledWith(ACCOUNT, expect.objectContaining({ story: true, userTags: ['f28'] }));
  });

  it('sends a reel with caption, feed flag and cover frame, then deletes the video', async () => {
    const res = await claimAndPublish(
      post({ kind: 'reel', media: [video()], coverSecond: 2, shareToFeed: false }) as never,
      NOW,
    );
    expect(res).toBe('published');
    expect(api.createVideoContainer).toHaveBeenCalledWith(
      ACCOUNT,
      expect.objectContaining({ videoUrl: VIDEO_URL, mediaType: 'REELS', caption: 'Merhaba #f28', shareToFeed: false, thumbOffsetMs: 2000 }),
    );
    expect(deleteVideos).toHaveBeenCalledWith([VIDEO_URL]);
  });

  it('sends a video story as a STORIES video container', async () => {
    await claimAndPublish(post({ kind: 'story', caption: '', media: [video()] }) as never, NOW);
    expect(api.createVideoContainer).toHaveBeenCalledWith(ACCOUNT, expect.objectContaining({ mediaType: 'STORIES' }));
  });

  it('builds a mixed carousel from child containers', async () => {
    api.createImageContainer.mockResolvedValueOnce('ch1');
    api.createVideoContainer.mockResolvedValueOnce('ch2');
    const res = await claimAndPublish(post({ kind: 'carousel', media: [img(), video()] }) as never, NOW);
    expect(res).toBe('published');
    expect(api.createImageContainer).toHaveBeenCalledWith(ACCOUNT, expect.objectContaining({ carouselItem: true }));
    expect(api.createVideoContainer).toHaveBeenCalledWith(ACCOUNT, expect.objectContaining({ mediaType: 'VIDEO' }));
    expect(api.createCarouselContainer).toHaveBeenCalledWith(ACCOUNT, ['ch1', 'ch2'], 'Merhaba #f28');
    expect(api.publishContainer).toHaveBeenCalledWith(ACCOUNT, 'parent');
  });

  it('waits for slow carousel children and keeps their ids', async () => {
    api.createImageContainer.mockResolvedValueOnce('ch1');
    api.createVideoContainer.mockResolvedValueOnce('ch2');
    api.containerStatus.mockResolvedValue({ code: 'IN_PROGRESS' });
    const res = await claimAndPublish(post({ kind: 'carousel', media: [img(), video()] }) as never, NOW);
    expect(res).toBe('pending');
    expect(api.createCarouselContainer).not.toHaveBeenCalled();
    expect(sets().some((s) => JSON.stringify(s.childIds) === '["ch1","ch2"]')).toBe(true);
  });

  it('continues a carousel from saved children without creating them again', async () => {
    const res = await claimAndPublish(
      post({ kind: 'carousel', media: [img(), video()], status: 'publishing', childIds: ['a', 'b'], runStartedAt: NOW.toISOString() }) as never,
      NOW,
    );
    expect(res).toBe('published');
    expect(api.createImageContainer).not.toHaveBeenCalled();
    expect(api.createCarouselContainer).toHaveBeenCalledWith(ACCOUNT, ['a', 'b'], 'Merhaba #f28');
  });

  it('never calls the API for a link-sticker story and sends a reminder', async () => {
    process.env.INSTAGRAM_REMINDER_EMAIL = 'ekip@example.com';
    const res = await claimAndPublish(post({ kind: 'story', linkSticker: true, linkUrl: 'https://f28.com.tr' }) as never, NOW);
    delete process.env.INSTAGRAM_REMINDER_EMAIL;
    expect(res).toBe('manual');
    expect(getPublishingAccount).not.toHaveBeenCalled();
    expect(sets().at(-1)).toMatchObject({ status: 'manual' });
    expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({ to: 'ekip@example.com' }));
  });

  it('keeps a slow container for the next check', async () => {
    api.containerStatus.mockResolvedValue({ code: 'IN_PROGRESS' });
    const res = await claimAndPublish(post() as never, NOW);
    expect(res).toBe('pending');
    expect(api.publishContainer).not.toHaveBeenCalled();
    expect(sets().some((s) => s.containerId === 'c1')).toBe(true);
  });

  it('gives up on a container that is still processing after 45 minutes', async () => {
    api.containerStatus.mockResolvedValue({ code: 'IN_PROGRESS' });
    const started = new Date(NOW.getTime() - 50 * 60_000).toISOString();
    const res = await claimAndPublish(post({ status: 'publishing', containerId: 'saved', runStartedAt: started }) as never, NOW);
    expect(res).toBe('failed');
  });

  it('continues a publishing item from its saved container', async () => {
    const res = await claimAndPublish(post({ status: 'publishing', containerId: 'saved', runStartedAt: NOW.toISOString() }) as never, NOW);
    expect(res).toBe('published');
    expect(api.createImageContainer).not.toHaveBeenCalled();
    expect(api.publishContainer).toHaveBeenCalledWith(ACCOUNT, 'saved');
  });

  it('does not publish twice when Instagram already published the container', async () => {
    api.containerStatus.mockResolvedValue({ code: 'PUBLISHED' });
    const res = await claimAndPublish(post({ status: 'publishing', containerId: 'saved' }) as never, NOW);
    expect(res).toBe('published');
    expect(api.publishContainer).not.toHaveBeenCalled();
  });

  it('keeps the container and flags “maybe published” when publish gets no answer', async () => {
    api.publishContainer.mockRejectedValueOnce(new MaybePublishedError('timeout'));
    const res = await claimAndPublish(post() as never, NOW);
    expect(res).toBe('failed');
    expect(sets().at(-1)).toMatchObject({ status: 'failed', error: MAYBE_PUBLISHED_MESSAGE, containerId: 'c1', maybePublished: true });
    expect(deleteVideos).not.toHaveBeenCalled();
  });

  it('fails with the account message when the account was removed', async () => {
    getPublishingAccount.mockRejectedValueOnce(new Error('Seçili Instagram hesabı panelden kaldırılmış; başka bir hesap seçin.'));
    const res = await claimAndPublish(post() as never, NOW);
    expect(res).toBe('failed');
    expect(sets().at(-1)!.error).toMatch(/kaldırılmış/);
  });

  it('marks failed on a container error', async () => {
    api.containerStatus.mockResolvedValue({ code: 'ERROR', detail: '2207026' });
    const res = await claimAndPublish(post() as never, NOW);
    expect(res).toBe('failed');
    expect(sets().at(-1)).toMatchObject({ status: 'failed' });
    expect(logActivity).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'social_fail' }));
  });

  it('skips on a 409 so two runners cannot publish twice', async () => {
    const orig = mock.client.patch;
    mock.client.patch = ((id: string) => {
      const p = orig(id);
      p.commit.mockRejectedValueOnce(Object.assign(new Error('conflict'), { statusCode: 409 }));
      return p;
    }) as typeof orig;
    const res = await claimAndPublish(post() as never, NOW);
    mock.client.patch = orig;
    expect(res).toBe('skipped');
    expect(getPublishingAccount).not.toHaveBeenCalled();
  });
});

describe('runDueSocial', () => {
  it('counts outcomes and never throws', async () => {
    mock.client.fetch.mockResolvedValueOnce([post()]);
    expect(await runDueSocial(NOW)).toEqual({ published: 1, failed: 0, manual: 0, pending: 0 });
    mock.client.fetch.mockRejectedValueOnce(new Error('network'));
    expect(await runDueSocial(NOW)).toEqual({ published: 0, failed: 0, manual: 0, pending: 0 });
  });
});

describe('graph errors', () => {
  it('explains an expired token in Turkish', () => {
    const err = describeGraphError({ error: { code: 190, message: 'Error validating access token' } }, 400);
    expect(err.message).toMatch(/erişim anahtarı geçersiz/);
    expect(err.code).toBe(190);
  });
});

describe('evaluateInstagram', () => {
  const later = new Date(NOW.getTime() + 50 * 86_400_000).toISOString();
  const none = { failed: 0, overdue: 0, videos: 0 };
  it('warns when no account is connected', () => {
    expect(evaluateInstagram([], none, true, NOW).status).toBe('warn');
  });
  it('errors on a refresh failure and names the account', () => {
    const r = evaluateInstagram([{ userId: '1', username: 'a', expiresAt: later }, { userId: '2', username: 'b', lastError: 'x' }], none, true, NOW);
    expect(r.status).toBe('error');
    expect(r.summary).toMatch(/@b/);
  });
  it('warns before a token expires and on failed posts', () => {
    const soon = new Date(NOW.getTime() + 3 * 86_400_000).toISOString();
    expect(evaluateInstagram([{ userId: '1', expiresAt: soon }], none, true, NOW).status).toBe('warn');
    expect(evaluateInstagram([{ userId: '1', expiresAt: later }], { ...none, failed: 2 }, true, NOW).summary).toBe('2 paylaşım başarısız.');
    expect(evaluateInstagram([{ userId: '1', expiresAt: later }, { userId: '2', expiresAt: later }], none, true, NOW).summary).toBe(
      '2 Instagram hesabı bağlı.',
    );
  });
  it('errors when video posts exist without video storage', () => {
    expect(evaluateInstagram([{ userId: '1', expiresAt: later }], { ...none, videos: 1 }, false, NOW).status).toBe('error');
  });
});
