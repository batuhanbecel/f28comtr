import 'server-only';

import { randomUUID } from 'node:crypto';

import { sendMail } from '@/lib/contactMail';

import { SYSTEM_ACTOR, logActivity } from './activity';
import { assertCan, type AdminUser } from './auth';
import { adminClient } from './client';
import { assertPrivateId } from './docs';
import {
  MaybePublishedError,
  containerStatus,
  createCarouselContainer,
  createImageContainer,
  createVideoContainer,
  mediaPermalink,
  publishContainer,
  type ContainerStatus,
  type InstagramAccount,
} from './instagramApi';
import {
  feedRatio,
  instagramImageUrl,
  isEditableStatus,
  isHttpUrl,
  isVideo,
  sanitizeSocialInput,
  socialLabel,
  socialProblems,
  validateSocialRunAt,
  type SocialInput,
  type SocialMedia,
  type SocialRow,
  type SocialStatus,
} from './social.shared';
import { getPublishingAccount } from './socialAccounts';
import { deleteVideos } from './socialBlob';

/**
 * Instagram posts planned in the panel. Items live in `admin.social.<uuid>`
 * (type adminSocialPost). Due items run on the same checks as the scheduler:
 * the Vercel cron and the panel sweep both call runDueSocial.
 *
 * Publishing is a small state machine so a slow Instagram never blocks a
 * request: create container(s) → wait for FINISHED (a few polls) → publish.
 * Carousels first build one child per slide (`childIds`), then the parent.
 * Anything still processing stays `publishing` with its ids saved, and the
 * next check continues from there. Video processing often takes minutes.
 */

type Actor = { id: string; name: string };

const ID_PREFIX = 'admin.social.' as const;
const BATCH = 3;
/** A `publishing` item is picked up again after this long. */
const RECHECK_MS = 60_000;
/** Give up on containers that are still not ready after this long. */
const GIVE_UP_MS = 45 * 60_000;
const POLLS = 4;
const POLL_MS = 3_000;
const ERROR_MAX = 300;

export const MAYBE_PUBLISHED_MESSAGE =
  'Instagram yanıt vermedi; paylaşım gitmiş olabilir. Hesabı kontrol edin: gittiyse “Paylaşıldı olarak işaretle”, gitmediyse “Tekrar dene” deyin (önce durum yeniden okunur, iki kez paylaşılmaz).';

const isConflict = (err: unknown) => (err as { statusCode?: number } | null)?.statusCode === 409;
const clip = (s: string, n = ERROR_MAX) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const errText = (err: unknown) => clip(err instanceof Error && err.message ? err.message : 'Beklenmeyen hata.');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Test hook: polling delay (tests set it to 0). */
export const timing = { pollMs: POLL_MS };

export interface SocialDoc extends Partial<SocialInput> {
  _id: string;
  _rev: string;
  status: SocialStatus;
  label?: string;
  runAt?: string;
  createdAt?: string;
  createdBy?: Actor;
  updatedAt?: string;
  runStartedAt?: string;
  checkedAt?: string;
  childIds?: string[];
  containerId?: string;
  mediaId?: string;
  permalink?: string;
  publishedAt?: string;
  publishedBy?: Actor;
  manual?: boolean;
  maybePublished?: boolean;
  error?: string;
  /** Legacy field of early drafts (photos only). */
  images?: unknown[];
}

const RESET_PUBLISH_STATE = ['containerId', 'childIds', 'maybePublished', 'runStartedAt', 'checkedAt'];

export function assertSocialId(id: unknown): string {
  return assertPrivateId(id, ID_PREFIX);
}

export function toSocialRow(d: SocialDoc): SocialRow {
  return {
    id: d._id,
    ...sanitizeSocialInput(d),
    status: d.status,
    createdByName: d.createdBy?.name ?? '',
    ...(d.runAt ? { runAt: d.runAt } : {}),
    ...(d.createdAt ? { createdAt: d.createdAt } : {}),
    ...(d.updatedAt ? { updatedAt: d.updatedAt } : {}),
    ...(d.publishedAt ? { publishedAt: d.publishedAt } : {}),
    ...(d.permalink ? { permalink: d.permalink } : {}),
    ...(d.error ? { error: d.error } : {}),
    ...(d.maybePublished ? { maybePublished: true } : {}),
  };
}

const videoUrls = (media: SocialMedia[] | undefined) => (media ?? []).filter(isVideo).map((v) => v.url);

async function readDoc(id: string): Promise<SocialDoc | null> {
  return adminClient().fetch<SocialDoc | null>(`*[_id == $id && _type == "adminSocialPost"][0]`, { id });
}

async function mustRead(id: string): Promise<SocialDoc> {
  const doc = await readDoc(assertSocialId(id));
  if (!doc) throw new Error('Paylaşım bulunamadı.');
  return doc;
}

async function commitGuarded(doc: SocialDoc, fields: Record<string, unknown>, unset: string[] = []): Promise<void> {
  let patch = adminClient().patch(doc._id).ifRevisionId(doc._rev).set(fields);
  if (unset.length) patch = patch.unset(unset);
  try {
    await patch.commit({ visibility: 'sync' });
  } catch (err) {
    if (isConflict(err)) throw new Error('Paylaşım az önce değişti, sayfayı yenileyin.');
    throw err;
  }
}

/* ── reads ───────────────────────────────────────────────────────────────── */

export async function listSocialPosts(limit = 300): Promise<SocialRow[]> {
  const n = Math.min(Math.max(limit, 1), 500);
  const docs = await adminClient().fetch<SocialDoc[]>(
    `*[_type == "adminSocialPost" && _id in path("admin.**")] | order(coalesce(runAt, updatedAt, createdAt) desc)[0...$n]`,
    { n },
  );
  return (docs ?? []).map(toSocialRow);
}

export async function getSocialPost(id: string): Promise<SocialRow | null> {
  let sid: string;
  try {
    sid = assertSocialId(id);
  } catch {
    return null;
  }
  const doc = await readDoc(sid);
  return doc ? toSocialRow(doc) : null;
}

/* ── edit ────────────────────────────────────────────────────────────────── */

export async function createSocialPost(raw: unknown, actor: AdminUser, now: Date = new Date()): Promise<{ id: string }> {
  assertCan(actor, 'social.edit');
  const input = sanitizeSocialInput(raw);
  const id = `${ID_PREFIX}${randomUUID()}`;
  await adminClient().create(
    {
      _id: id,
      _type: 'adminSocialPost',
      ...input,
      label: socialLabel(input),
      status: 'draft',
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      createdBy: { id: actor.id, name: actor.name },
    },
    { visibility: 'sync' },
  );
  return { id };
}

/**
 * Save the content. Authors may only touch drafts; a scheduled item that no
 * longer passes the checks goes back to draft so it never runs half-made.
 */
export async function updateSocialPost(
  id: string,
  raw: unknown,
  actor: AdminUser,
  now: Date = new Date(),
): Promise<{ status: SocialStatus }> {
  assertCan(actor, 'social.edit');
  const doc = await mustRead(id);
  if (!isEditableStatus(doc.status)) throw new Error('Yayınlanan ya da yayınlanmakta olan paylaşım düzenlenemez.');
  if (doc.status !== 'draft') assertCan(actor, 'social.publish');
  const input = sanitizeSocialInput(raw);
  let status = doc.status;
  const unset: string[] = ['images'];
  if (status === 'scheduled' && socialProblems(input).length) {
    status = 'draft';
    unset.push('runAt');
  }
  if (status === 'failed') {
    // Content changed: start over with new containers.
    status = 'draft';
    unset.push('error', 'runAt', ...RESET_PUBLISH_STATE);
  }
  await commitGuarded(doc, { ...input, label: socialLabel(input), status, updatedAt: now.toISOString() }, unset);
  // Videos dropped from the post are no longer needed.
  const kept = new Set(videoUrls(input.media));
  const dropped = videoUrls(sanitizeSocialInput(doc).media).filter((u) => !kept.has(u));
  if (dropped.length) await deleteVideos(dropped);
  return { status };
}

export async function scheduleSocialPost(id: string, runAt: string, actor: AdminUser, now: Date = new Date()): Promise<void> {
  assertCan(actor, 'social.publish');
  const doc = await mustRead(id);
  if (!isEditableStatus(doc.status)) throw new Error('Bu paylaşım planlanamaz.');
  const problems = socialProblems(sanitizeSocialInput(doc));
  if (problems.length) throw new Error(problems.join(' '));
  const timeProblem = validateSocialRunAt(runAt, now);
  if (timeProblem) throw new Error(timeProblem);
  const iso = new Date(runAt).toISOString();
  const keepContainer = doc.maybePublished === true;
  await commitGuarded(
    doc,
    { status: 'scheduled', runAt: iso, updatedAt: now.toISOString() },
    ['error', ...(keepContainer ? ['runStartedAt', 'checkedAt'] : RESET_PUBLISH_STATE)],
  );
  logActivity(actor, {
    action: 'social_schedule',
    targetId: doc._id,
    targetType: 'adminSocialPost',
    label: doc.label ?? socialLabel(sanitizeSocialInput(doc)),
    detail: iso,
  });
}

export async function unscheduleSocialPost(id: string, actor: AdminUser, now: Date = new Date()): Promise<void> {
  assertCan(actor, 'social.publish');
  const doc = await mustRead(id);
  if (doc.status !== 'scheduled' && doc.status !== 'manual') throw new Error('Yalnızca planlı paylaşımlar taslağa alınabilir.');
  await commitGuarded(doc, { status: 'draft', updatedAt: now.toISOString() }, ['runAt', ...RESET_PUBLISH_STATE]);
}

/** Record that a post was shared from the phone (link-sticker stories, or a "maybe published" one). */
export async function markSocialPublished(
  id: string,
  permalink: string,
  actor: AdminUser,
  now: Date = new Date(),
): Promise<void> {
  assertCan(actor, 'social.publish');
  const doc = await mustRead(id);
  if (doc.status === 'published' || doc.status === 'publishing') throw new Error('Paylaşım zaten yayında ya da yayınlanıyor.');
  const link = permalink.trim();
  if (link && !(isHttpUrl(link) && /^https:\/\/(www\.)?instagram\.com\//.test(link))) {
    throw new Error('Bağlantı bir instagram.com adresi olmalı.');
  }
  await commitGuarded(
    doc,
    {
      status: 'published',
      manual: true,
      publishedAt: now.toISOString(),
      publishedBy: { id: actor.id, name: actor.name },
      updatedAt: now.toISOString(),
      ...(link ? { permalink: link } : {}),
    },
    ['error', ...RESET_PUBLISH_STATE],
  );
  await deleteVideos(videoUrls(sanitizeSocialInput(doc).media));
  logActivity(actor, {
    action: 'social_publish',
    targetId: doc._id,
    targetType: 'adminSocialPost',
    label: doc.label ?? socialLabel(sanitizeSocialInput(doc)),
    detail: 'Elle paylaşıldı olarak işaretlendi',
  });
}

/**
 * Delete the panel record (the Instagram post itself stays). Drafts need
 * social.edit; anything else social.publish. Items being published cannot go.
 */
export async function deleteSocialPost(id: string, actor: AdminUser): Promise<void> {
  assertCan(actor, 'social.edit');
  const doc = await mustRead(id);
  if (doc.status === 'publishing') throw new Error('Yayınlanmakta olan paylaşım silinemez.');
  if (doc.status !== 'draft') assertCan(actor, 'social.publish');
  try {
    await adminClient().transaction().delete(doc._id).commit({ visibility: 'sync' });
  } catch (err) {
    if (isConflict(err)) throw new Error('Paylaşım az önce değişti, sayfayı yenileyin.');
    throw err;
  }
  await deleteVideos(videoUrls(sanitizeSocialInput(doc).media));
  logActivity(actor, {
    action: 'social_delete',
    targetId: doc._id,
    targetType: 'adminSocialPost',
    label: doc.label ?? socialLabel(sanitizeSocialInput(doc)),
  });
}

/* ── execution ───────────────────────────────────────────────────────────── */

type Outcome = 'published' | 'pending' | 'manual' | 'failed' | 'skipped';

async function reminderAddress(doc: SocialDoc): Promise<string | null> {
  const fallback = process.env.INSTAGRAM_REMINDER_EMAIL?.trim() || null;
  const uid = doc.createdBy?.id;
  if (!uid || !uid.startsWith('admin.user.')) return fallback;
  try {
    const email = await adminClient().fetch<string | null>(`*[_id == $id && _type == "adminUser"][0].email`, { id: uid });
    return typeof email === 'string' && email.includes('@') ? email : fallback;
  } catch {
    return fallback;
  }
}

async function sendReminder(doc: SocialDoc, input: SocialInput): Promise<void> {
  const to = await reminderAddress(doc);
  if (!to) return;
  const site = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/+$/, '') || '';
  const link = `${site}/admin/social/${doc._id}`;
  try {
    await sendMail({
      to,
      fromName: 'f/2.8 Panel',
      subject: 'Instagram story paylaşma zamanı',
      text: [
        'Link sticker’lı story’nin paylaşım zamanı geldi.',
        'Instagram API sticker eklemediği için bu story’yi telefondan paylaşmanız gerekiyor.',
        '',
        `Dosyayı indirin ve bağlantıyı kopyalayın: ${link}`,
        `Link sticker: ${input.linkUrl}`,
        '',
        'Paylaştıktan sonra panelde “Paylaşıldı olarak işaretle” deyin.',
      ].join('\n'),
    });
  } catch (err) {
    console.error('[admin/social] reminder failed', err instanceof Error ? err.message : 'unknown');
  }
}

async function finish(doc: SocialDoc, fields: Record<string, unknown>, unset: string[] = []): Promise<void> {
  try {
    let patch = adminClient().patch(doc._id).set({ ...fields, updatedAt: new Date().toISOString() });
    if (unset.length) patch = patch.unset(unset);
    await patch.commit();
  } catch (err) {
    console.error('[admin/social] status write failed', err instanceof Error ? err.message : 'unknown');
  }
}

function imageUrlOrThrow(url: string | null): string {
  if (!url) throw new Error('Görsel adresi oluşturulamadı.');
  return url;
}

/** One container for a single-item post (image, reel or story). */
async function createSingle(input: SocialInput, account: InstagramAccount): Promise<string> {
  const item = input.media[0];
  const thumbOffsetMs = input.coverSecond != null ? input.coverSecond * 1000 : undefined;
  if (input.kind === 'story') {
    if (isVideo(item)) {
      return createVideoContainer(account, { videoUrl: item.url, mediaType: 'STORIES', thumbOffsetMs, userTags: input.userTags });
    }
    return createImageContainer(account, { imageUrl: imageUrlOrThrow(instagramImageUrl(item, 'story')), story: true, userTags: input.userTags });
  }
  if (input.kind === 'reel') {
    if (!isVideo(item)) throw new Error('Reel için bir video gerekli.');
    return createVideoContainer(account, {
      videoUrl: item.url,
      mediaType: 'REELS',
      caption: input.caption,
      shareToFeed: input.shareToFeed,
      userTags: input.userTags,
      ...(input.cover ? { coverUrl: imageUrlOrThrow(instagramImageUrl(input.cover, 'story')) } : { thumbOffsetMs }),
    });
  }
  if (isVideo(item)) throw new Error('Video için Reel türünü seçin.');
  return createImageContainer(account, {
    imageUrl: imageUrlOrThrow(instagramImageUrl(item, 'feed')),
    caption: input.caption,
    userTags: input.userTags,
  });
}

/** One child container per carousel slide; photos share the first slide's ratio. */
async function createChildren(input: SocialInput, account: InstagramAccount): Promise<string[]> {
  const ratio = input.media[0] ? feedRatio(input.media[0]) : undefined;
  const ids: string[] = [];
  for (const [i, item] of input.media.entries()) {
    ids.push(
      isVideo(item)
        ? await createVideoContainer(account, { videoUrl: item.url, mediaType: 'VIDEO' })
        : await createImageContainer(account, {
            imageUrl: imageUrlOrThrow(instagramImageUrl(item, 'feed', ratio)),
            carouselItem: true,
            // Tags go on the first slide only.
            userTags: i === 0 ? input.userTags : [],
          }),
    );
  }
  return ids;
}

/** Poll until every container leaves IN_PROGRESS (or the polls run out). */
async function waitFor(account: InstagramAccount, ids: string[]): Promise<{ code: ContainerStatus; detail?: string }> {
  let last: { code: ContainerStatus; detail?: string } = { code: 'IN_PROGRESS' };
  for (let i = 0; i < POLLS; i++) {
    const all = await Promise.all(ids.map((id) => containerStatus(account, id)));
    const bad = all.find((s) => s.code === 'ERROR' || s.code === 'EXPIRED');
    if (bad) return bad;
    if (all.every((s) => s.code === 'FINISHED' || s.code === 'PUBLISHED')) {
      return all.every((s) => s.code === 'PUBLISHED') ? { code: 'PUBLISHED' } : { code: 'FINISHED' };
    }
    last = { code: 'IN_PROGRESS' };
    if (i < POLLS - 1) await sleep(timing.pollMs);
  }
  return last;
}

/**
 * Claim one item (revision-guarded) and move it as far as it can go now.
 * Never throws.
 */
export async function claimAndPublish(doc: SocialDoc, now: Date, actor: Actor = SYSTEM_ACTOR): Promise<Outcome> {
  const client = adminClient();
  const firstClaim = doc.status !== 'publishing';
  try {
    await client
      .patch(doc._id)
      .ifRevisionId(doc._rev)
      .set({ status: 'publishing', ...(firstClaim ? { runStartedAt: now.toISOString() } : {}), checkedAt: now.toISOString() })
      .commit({ visibility: 'sync' });
  } catch (err) {
    if (!isConflict(err)) console.error('[admin/social] claim failed', err instanceof Error ? err.message : 'unknown');
    return 'skipped';
  }
  const input = sanitizeSocialInput(doc);
  const label = doc.label ?? socialLabel(input);

  if (input.linkSticker) {
    await finish(doc, { status: 'manual' }, ['runStartedAt', 'checkedAt']);
    await sendReminder(doc, input);
    logActivity(actor, { action: 'social_manual', targetId: doc._id, targetType: 'adminSocialPost', label });
    return 'manual';
  }

  const fail = async (message: string, keep: Record<string, unknown> = {}): Promise<Outcome> => {
    const keepIds = Object.keys(keep).length > 0;
    await finish(doc, { status: 'failed', error: clip(message), ...keep }, keepIds ? ['runStartedAt', 'checkedAt'] : RESET_PUBLISH_STATE);
    logActivity(actor, { action: 'social_fail', targetId: doc._id, targetType: 'adminSocialPost', label, detail: clip(message) });
    return 'failed';
  };
  const started = doc.runStartedAt && !firstClaim ? Date.parse(doc.runStartedAt) : now.getTime();
  const stillWaiting = async (): Promise<Outcome> =>
    now.getTime() - started > GIVE_UP_MS ? fail('Instagram medyayı 45 dakikada işleyemedi.') : 'pending';

  let containerId = doc.containerId;
  try {
    const problems = socialProblems(input);
    if (problems.length && !containerId) return fail(problems.join(' '));
    const account = await getPublishingAccount(input.accountId);

    if (!containerId && input.kind === 'carousel') {
      let childIds = doc.childIds;
      if (!childIds?.length) {
        childIds = await createChildren(input, account);
        await finish(doc, { childIds });
      }
      const children = await waitFor(account, childIds);
      if (children.code === 'IN_PROGRESS') return stillWaiting();
      if (children.code === 'ERROR' || children.code === 'EXPIRED') {
        return fail(`Instagram carousel öğelerinden birini işleyemedi${children.detail ? ` (${children.detail})` : ''}.`);
      }
      containerId = await createCarouselContainer(account, childIds, input.caption);
      await finish(doc, { containerId });
    } else if (!containerId) {
      containerId = await createSingle(input, account);
      await finish(doc, { containerId });
    }

    const status = await waitFor(account, [containerId]);
    if (status.code === 'IN_PROGRESS') return stillWaiting();
    if (status.code === 'ERROR') return fail(`Instagram medyayı işleyemedi${status.detail ? ` (${status.detail})` : ''}.`);
    if (status.code === 'EXPIRED') return fail('Instagram medya kabının süresi doldu; tekrar deneyin.');

    // FINISHED → publish. PUBLISHED means an earlier attempt went out but could not be recorded.
    const mediaId = status.code === 'FINISHED' ? await publishContainer(account, containerId) : undefined;
    const permalink = mediaId ? await mediaPermalink(account, mediaId) : undefined;
    await finish(
      doc,
      {
        status: 'published',
        publishedAt: new Date().toISOString(),
        publishedBy: { id: actor.id, name: actor.name },
        ...(mediaId ? { mediaId } : {}),
        ...(permalink ? { permalink } : {}),
      },
      ['error', 'maybePublished', 'runStartedAt', 'checkedAt'],
    );
    await deleteVideos(videoUrls(input.media));
    logActivity(actor, { action: 'social_publish', targetId: doc._id, targetType: 'adminSocialPost', label });
    return 'published';
  } catch (err) {
    if (err instanceof MaybePublishedError && containerId) {
      // Keep the container: the next attempt reads its status before publishing again.
      return fail(MAYBE_PUBLISHED_MESSAGE, { containerId, maybePublished: true });
    }
    return fail(errText(err));
  }
}

/** Run everything that is due. Never throws. */
export async function runDueSocial(now: Date): Promise<{ published: number; failed: number; manual: number; pending: number }> {
  const result = { published: 0, failed: 0, manual: 0, pending: 0 };
  try {
    const recheck = new Date(now.getTime() - RECHECK_MS).toISOString();
    const items = await adminClient().fetch<SocialDoc[]>(
      `*[_type == "adminSocialPost" && _id in path("admin.**") && (
        status == "scheduled" && runAt <= $now ||
        status == "publishing" && coalesce(checkedAt, runStartedAt) < $recheck
      )] | order(runAt asc)[0...${BATCH}]`,
      { now: now.toISOString(), recheck },
    );
    for (const item of items ?? []) {
      const outcome = await claimAndPublish(item, now);
      if (outcome !== 'skipped') result[outcome] += 1;
    }
  } catch (err) {
    console.error('[admin/social] sweep failed', err instanceof Error ? err.message : 'unknown');
  }
  return result;
}

/** "Şimdi paylaş" / "Tekrar dene" from the panel. */
export async function publishSocialNow(id: string, actor: AdminUser, now: Date = new Date()): Promise<Outcome> {
  assertCan(actor, 'social.publish');
  const doc = await mustRead(id);
  if (doc.status === 'published') throw new Error('Paylaşım zaten yayında.');
  if (doc.status === 'publishing') throw new Error('Paylaşım şu an yayınlanıyor.');
  const input = sanitizeSocialInput(doc);
  if (input.linkSticker) throw new Error('Link sticker’lı story API ile paylaşılamaz; telefondan paylaşıp işaretleyin.');
  const problems = socialProblems(input);
  if (problems.length) throw new Error(problems.join(' '));
  // A failed attempt starts over, unless it may have gone out: then its container is re-read first.
  const fresh = doc.status === 'failed' && !doc.maybePublished;
  const outcome = await claimAndPublish(
    { ...doc, ...(fresh ? { containerId: undefined, childIds: undefined } : {}) },
    now,
    actor,
  );
  if (outcome === 'skipped') throw new Error('Paylaşım başka bir işlem tarafından çalıştırılıyor.');
  return outcome;
}
