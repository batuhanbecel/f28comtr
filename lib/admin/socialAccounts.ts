import 'server-only';

import { randomUUID } from 'node:crypto';

import { logActivity } from './activity';
import { assertCan, type AdminUser } from './auth';
import { adminClient } from './client';
import { assertPrivateId } from './docs';
import { InstagramError, lookupToken, refreshToken, type InstagramAccount } from './instagramApi';
import type { SocialAccountRow } from './social.shared';

/**
 * Connected Instagram accounts: one `admin.igaccount.<uuid>` document
 * (type adminInstagramAccount) per account, holding its long-lived token.
 * Tokens are written here and read only by the publisher / refresher; no
 * function in this file returns a token to a caller outside lib/admin.
 * The cron refreshes each token weekly (valid 60 days from each refresh).
 */

const ID_PREFIX = 'admin.igaccount.' as const;
const DAY_MS = 86_400_000;
export const REFRESH_AFTER_MS = 7 * DAY_MS;
const TOKEN_RE = /^[A-Za-z0-9._|-]{20,1000}$/;

interface AccountDoc {
  _id: string;
  _rev: string;
  userId: string;
  username?: string;
  accessToken: string;
  refreshedAt?: string;
  expiresAt?: string;
  lastError?: string;
  createdAt?: string;
  createdBy?: { id: string; name: string };
}

export function assertAccountId(id: unknown): string {
  return assertPrivateId(id, ID_PREFIX);
}

function cleanToken(raw: unknown): string {
  const token = typeof raw === 'string' ? raw.trim() : '';
  if (!TOKEN_RE.test(token)) throw new Error('Geçerli bir Instagram erişim anahtarı yapıştırın.');
  return token;
}

function toRow(d: AccountDoc): SocialAccountRow {
  return {
    id: d._id,
    userId: d.userId,
    ...(d.username ? { username: d.username } : {}),
    ...(d.expiresAt ? { expiresAt: d.expiresAt } : {}),
    ...(d.refreshedAt ? { refreshedAt: d.refreshedAt } : {}),
    ...(d.lastError ? { lastError: d.lastError } : {}),
  };
}

const PUBLIC_FIELDS = `_id, userId, username, expiresAt, refreshedAt, lastError`;

/** Accounts without their tokens, oldest first (the first one is the editor's default). */
export async function listSocialAccounts(): Promise<SocialAccountRow[]> {
  const docs = await adminClient().fetch<AccountDoc[]>(
    `*[_type == "adminInstagramAccount" && _id in path("admin.igaccount.*")] | order(createdAt asc){${PUBLIC_FIELDS}}`,
  );
  return (docs ?? []).map(toRow);
}

/** Token + ids for publishing. Throws a Turkish message when the account is gone. */
export async function getPublishingAccount(id: string | undefined): Promise<InstagramAccount> {
  if (!id) throw new InstagramError('Paylaşım için bir Instagram hesabı seçilmemiş.');
  const doc = await adminClient().fetch<AccountDoc | null>(`*[_id == $id && _type == "adminInstagramAccount"][0]`, {
    id: assertAccountId(id),
  });
  if (!doc?.accessToken) throw new InstagramError('Seçili Instagram hesabı panelden kaldırılmış; başka bir hesap seçin.');
  return { id: doc._id, token: doc.accessToken, userId: doc.userId, ...(doc.username ? { username: doc.username } : {}) };
}

/* ── manage (social.accounts) ────────────────────────────────────────────── */

export async function addSocialAccount(rawToken: unknown, actor: AdminUser, now: Date = new Date()): Promise<SocialAccountRow> {
  assertCan(actor, 'social.accounts');
  const token = cleanToken(rawToken);
  const me = await lookupToken(token);
  const client = adminClient();
  const existing = await client.fetch<{ _id: string } | null>(
    `*[_type == "adminInstagramAccount" && _id in path("admin.igaccount.*") && userId == $userId][0]{_id}`,
    { userId: me.userId },
  );
  if (existing) throw new Error(`@${me.username ?? me.userId} zaten bağlı; anahtarını değiştirmek için "Anahtarı yenile" deyin.`);
  const doc = {
    _id: `${ID_PREFIX}${randomUUID()}`,
    _type: 'adminInstagramAccount',
    userId: me.userId,
    ...(me.username ? { username: me.username } : {}),
    accessToken: token,
    // A pasted token counts as issued now; the first refresh waits REFRESH_AFTER_MS.
    refreshedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + 60 * DAY_MS).toISOString(),
    createdAt: now.toISOString(),
    createdBy: { id: actor.id, name: actor.name },
  };
  await client.create(doc, { visibility: 'sync' });
  logActivity(actor, {
    action: 'social_account_add',
    targetId: doc._id,
    targetType: 'adminInstagramAccount',
    label: me.username ? `@${me.username}` : me.userId,
  });
  return toRow({ ...doc, _rev: '' });
}

/** Paste a new token for the same Instagram account (e.g. after it expired). */
export async function replaceSocialToken(id: string, rawToken: unknown, actor: AdminUser, now: Date = new Date()): Promise<void> {
  assertCan(actor, 'social.accounts');
  const aid = assertAccountId(id);
  const token = cleanToken(rawToken);
  const client = adminClient();
  const doc = await client.fetch<AccountDoc | null>(`*[_id == $id && _type == "adminInstagramAccount"][0]`, { id: aid });
  if (!doc) throw new Error('Hesap bulunamadı.');
  const me = await lookupToken(token);
  if (me.userId !== doc.userId) throw new Error('Bu anahtar başka bir Instagram hesabına ait.');
  await client
    .patch(aid)
    .set({
      accessToken: token,
      refreshedAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + 60 * DAY_MS).toISOString(),
      ...(me.username ? { username: me.username } : {}),
    })
    .unset(['lastError'])
    .commit({ visibility: 'sync' });
  logActivity(actor, {
    action: 'social_account_token',
    targetId: aid,
    targetType: 'adminInstagramAccount',
    label: me.username ? `@${me.username}` : doc.userId,
  });
}

/** Disconnect. Refuses while planned or running posts use the account. */
export async function removeSocialAccount(id: string, actor: AdminUser): Promise<void> {
  assertCan(actor, 'social.accounts');
  const aid = assertAccountId(id);
  const client = adminClient();
  const found = await client.fetch<{ doc: AccountDoc | null; busy: number }>(
    `{
      "doc": *[_id == $id && _type == "adminInstagramAccount"][0]{_id, username, userId},
      "busy": count(*[_type == "adminSocialPost" && _id in path("admin.social.*") && accountId == $id && status in ["scheduled", "publishing", "manual"]])
    }`,
    { id: aid },
  );
  if (!found.doc) throw new Error('Hesap bulunamadı.');
  if (found.busy > 0) throw new Error(`Bu hesapta ${found.busy} planlı paylaşım var; önce onları taslağa alın ya da başka hesaba taşıyın.`);
  await client.transaction().delete(aid).commit({ visibility: 'sync' });
  logActivity(actor, {
    action: 'social_account_remove',
    targetId: aid,
    targetType: 'adminInstagramAccount',
    label: found.doc.username ? `@${found.doc.username}` : found.doc.userId,
  });
}

/* ── cron ────────────────────────────────────────────────────────────────── */

/** Refresh every token older than REFRESH_AFTER_MS. Returns how many were refreshed; never throws. */
export async function refreshDueTokens(now: Date): Promise<{ refreshed: number; failed: number }> {
  const result = { refreshed: 0, failed: 0 };
  const before = new Date(now.getTime() - REFRESH_AFTER_MS).toISOString();
  const client = adminClient();
  let docs: AccountDoc[] = [];
  try {
    docs = await client.fetch<AccountDoc[]>(
      `*[_type == "adminInstagramAccount" && _id in path("admin.igaccount.*") && (!defined(refreshedAt) || refreshedAt < $before)]`,
      { before },
    );
  } catch (err) {
    console.error('[admin/social] token list failed', err instanceof Error ? err.message : 'unknown');
    return result;
  }
  for (const doc of docs ?? []) {
    try {
      const next = await refreshToken(doc.accessToken);
      await client
        .patch(doc._id)
        .ifRevisionId(doc._rev)
        .set({
          accessToken: next.token,
          refreshedAt: now.toISOString(),
          expiresAt: new Date(now.getTime() + next.expiresInSec * 1000).toISOString(),
        })
        .unset(['lastError'])
        .commit();
      result.refreshed += 1;
    } catch (err) {
      result.failed += 1;
      const message = err instanceof Error ? err.message.slice(0, 300) : 'bilinmeyen';
      await client
        .patch(doc._id)
        .set({ lastError: message })
        .commit()
        .catch(() => undefined);
    }
  }
  return result;
}
