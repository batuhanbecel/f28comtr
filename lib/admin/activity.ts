import 'server-only';

import { randomUUID } from 'node:crypto';
import { after } from 'next/server';

import { adminClient } from './client';
import type { ActivityAction, ActivityEntry } from './types';

/**
 * Activity log: one `admin.log.<YYYY-MM-DD>` (Istanbul date, type
 * adminLogDay) document per day with an `entries` array. Writes run in
 * after() so they never slow or fail the action that logs them. Autosaves,
 * reorders, discards and palette searches are never logged.
 */

export const SYSTEM_ACTOR = { id: 'system', name: 'Zamanlayıcı' } as const;
export const ACTIVITY_DAY_CAP = 1000;
/** Failed logins have their own daily budget so they never crowd out content actions. */
export const LOGIN_FAILED_DAY_CAP = 200;
export const LOGIN_FAILED_CAP_NOTE = 'Günlük hatalı giriş kaydı sınırına ulaşıldı; bugünkü sonraki denemeler kaydedilmez.';
export const ACTIVITY_DETAIL_MAX = 300;
export const ACTIVITY_KEEP_DAYS = 180;

type Actor = { id: string; name: string };
export type ActivityInput = Omit<ActivityEntry, '_key' | 'at' | 'actor'>;

const DAY_FORMAT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Istanbul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** YYYY-MM-DD of `date` in Europe/Istanbul. */
export function istanbulDay(date: Date = new Date()): string {
  return DAY_FORMAT.format(date);
}

export function logDocId(day: string): string {
  return `admin.log.${day}`;
}

const DESTRUCTIVE_ACTIONS: ReadonlySet<ActivityAction> = new Set<ActivityAction>([
  'trash',
  'purge',
  'restore',
  'unpublish',
  'revision_restore',
  'media_delete',
  'message_delete',
  'social_delete',
  'social_account_remove',
]);

/**
 * Logins, user/password changes and destructive actions (trash, purge,
 * restore, unpublish, revision restore, media/message delete, bulk_*) are
 * still recorded on a day past the cap. `login_failed` is never exempt: it
 * has its own LOGIN_FAILED_DAY_CAP budget.
 */
export function isCapExempt(action: ActivityAction): boolean {
  return (
    action === 'login' ||
    action === 'sessions_revoke' ||
    action === 'backup_export' ||
    action === 'message_export' ||
    action.startsWith('two_factor_') ||
    action.startsWith('share_') ||
    action.startsWith('user_') ||
    action.startsWith('password_') ||
    action.startsWith('bulk_') ||
    DESTRUCTIVE_ACTIONS.has(action)
  );
}

/**
 * Pure: whether `entry` may be written given today's counts, and the entry to
 * write. Failed logins only count against LOGIN_FAILED_DAY_CAP (the last one
 * that fits carries a note); everything else counts against ACTIVITY_DAY_CAP
 * excluding failed logins, so unauthenticated traffic can never fill it.
 */
export function admitEntry(
  entry: ActivityEntry,
  counts: { content: number; failed: number },
): ActivityEntry | null {
  if (entry.action === 'login_failed') {
    if (counts.failed >= LOGIN_FAILED_DAY_CAP) return null;
    if (counts.failed === LOGIN_FAILED_DAY_CAP - 1) return { ...entry, detail: LOGIN_FAILED_CAP_NOTE };
    return entry;
  }
  if (counts.content >= ACTIVITY_DAY_CAP && !isCapExempt(entry.action)) return null;
  return entry;
}

function clip(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const s = value.trim();
  if (!s) return undefined;
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** Pure: a normalized entry (strings clipped, detail ≤ 300 chars, only known keys). */
export function buildEntry(actor: Actor, e: ActivityInput, now: Date = new Date(), key: string = newKey()): ActivityEntry {
  const entry: ActivityEntry = {
    _key: key,
    at: now.toISOString(),
    actor: { id: clip(actor.id, 128) ?? 'unknown', name: clip(actor.name, 120) ?? 'Bilinmeyen' },
    action: e.action,
  };
  const targetId = clip(e.targetId, 128);
  const targetType = clip(e.targetType, 64);
  const label = clip(e.label, 200);
  const detail = clip(e.detail, ACTIVITY_DETAIL_MAX);
  if (targetId) entry.targetId = targetId;
  if (targetType) entry.targetType = targetType;
  if (label) entry.label = label;
  if (detail) entry.detail = detail;
  return entry;
}

function newKey(): string {
  return randomUUID().replace(/-/g, '').slice(0, 12);
}

/** Masks an e-mail for logs: `a***@x.com`. */
export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!domain) return `${(local ?? '').slice(0, 1)}***`;
  return `${local.slice(0, 1)}***@${domain.slice(0, 80)}`;
}

/** Appends one entry to today's log document. Never throws. */
export async function writeActivity(entry: ActivityEntry): Promise<void> {
  try {
    const client = adminClient();
    const day = istanbulDay(new Date(entry.at));
    const id = logDocId(day);
    const counts = await client.fetch<{ content?: number | null; failed?: number | null } | null>(
      `*[_id==$id][0]{"content": count(entries[action != "login_failed"]), "failed": count(entries[action == "login_failed"])}`,
      { id },
    );
    const admitted = admitEntry(entry, { content: counts?.content ?? 0, failed: counts?.failed ?? 0 });
    if (!admitted) return;
    await client.createIfNotExists({ _id: id, _type: 'adminLogDay', day, entries: [] });
    await client.patch(id).setIfMissing({ entries: [] }).insert('after', 'entries[-1]', [admitted]).commit({ visibility: 'async' });
  } catch (err) {
    console.error('[admin/activity] write failed', err instanceof Error ? err.message : 'unknown');
  }
}

/**
 * Records `e` for `actor` after the response. Fire-and-forget: never throws,
 * never blocks. Accepts an AdminUser or a plain {id, name} (SYSTEM_ACTOR).
 */
export function logActivity(actor: Actor, e: ActivityInput): void {
  try {
    const entry = buildEntry({ id: actor.id, name: actor.name }, e);
    try {
      after(() => writeActivity(entry));
    } catch {
      // Outside a request scope (scripts, tests): write directly.
      void writeActivity(entry);
    }
  } catch (err) {
    console.error('[admin/activity] log failed', err instanceof Error ? err.message : 'unknown');
  }
}

/** Pure: entries flattened from day docs, filtered, newest first. */
export function flattenActivity(
  days: { entries?: ActivityEntry[] | null }[],
  opts: { actorId?: string; action?: ActivityAction; limit?: number } = {},
): ActivityEntry[] {
  const limit = Math.min(Math.max(1, Math.floor(opts.limit ?? 200)), 2000);
  return days
    .flatMap((d) => d.entries ?? [])
    .filter((e) => e && typeof e.at === 'string')
    .filter((e) => !opts.actorId || e.actor?.id === opts.actorId)
    .filter((e) => !opts.action || e.action === opts.action)
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
    .slice(0, limit);
}

/** Recent activity, newest first. days: default 7, max 180. */
export async function listActivity(opts: {
  days?: number;
  actorId?: string;
  action?: ActivityAction;
  limit?: number;
}): Promise<ActivityEntry[]> {
  const days = Math.min(Math.max(1, Math.floor(opts.days ?? 7)), ACTIVITY_KEEP_DAYS);
  const from = istanbulDay(new Date(Date.now() - (days - 1) * 86_400_000));
  const docs = await adminClient().fetch<{ entries?: ActivityEntry[] }[]>(
    `*[_type=="adminLogDay" && _id in path("admin.log.*") && day >= $from] | order(day desc){entries}`,
    { from },
  );
  return flattenActivity(docs, opts);
}

/** Deletes day documents older than `keepDays`. Returns how many. */
export async function pruneActivity(now: Date, keepDays = ACTIVITY_KEEP_DAYS): Promise<number> {
  const client = adminClient();
  const cutoff = istanbulDay(new Date(now.getTime() - keepDays * 86_400_000));
  const ids = await client.fetch<string[]>(
    `*[_type=="adminLogDay" && _id in path("admin.log.*") && day < $cutoff][0...200]._id`,
    { cutoff },
  );
  if (ids.length === 0) return 0;
  let tx = client.transaction();
  for (const id of ids) tx = tx.delete(id);
  await tx.commit({ visibility: 'async' });
  return ids.length;
}
