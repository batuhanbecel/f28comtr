import 'server-only';

import { randomUUID } from 'node:crypto';

import { SYSTEM_ACTOR, logActivity } from './activity';
import { assertCan, type AdminUser } from './auth';
import { adminClient } from './client';
import { assertDocId, assertPrivateId, docLabel, publishDocument, toDraftId, unpublishDocument } from './docs';
import { publishProblemsFor } from './publishChecks';
import {
  SCHEDULABLE_TYPES,
  tabOfStatus,
  validateRunAt,
  type ScheduleAction,
  type ScheduleRow,
  type ScheduleStatus,
  type ScheduleTab,
} from './schedule.shared';

/**
 * Own scheduler. Items live in `admin.schedule.<uuid>` (type adminSchedule).
 * They run on the first check after their time: the daily Vercel cron and the
 * opportunistic sweep (maybeSweep) both call runDueSchedules.
 */

type Actor = { id: string; name: string };

const BATCH = 20;
const STALE_MS = 10 * 60_000;
const ERROR_MAX = 300;

const isConflict = (err: unknown) => (err as { statusCode?: number } | null)?.statusCode === 409;
const clip = (s: string, n = ERROR_MAX) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const errText = (err: unknown) => clip(err instanceof Error && err.message ? err.message : 'Beklenmeyen hata.');

interface ScheduleDoc {
  _id: string;
  _rev: string;
  docId: string;
  docType: string;
  label: string;
  action: ScheduleAction;
  runAt: string;
  status: ScheduleStatus;
  createdAt?: string;
  createdBy?: Actor;
  runStartedAt?: string;
  executedAt?: string;
  error?: string;
}

export function toRow(d: ScheduleDoc): ScheduleRow {
  return {
    id: d._id,
    docId: d.docId,
    docType: d.docType,
    label: d.label,
    action: d.action,
    runAt: d.runAt,
    status: d.status,
    createdByName: d.createdBy?.name ?? '',
    ...(d.executedAt ? { executedAt: d.executedAt } : {}),
    ...(d.error ? { error: d.error } : {}),
  };
}

/* ── create / cancel ─────────────────────────────────────────────────────── */

export async function createSchedule(
  input: { docId: string; docType: string; action: ScheduleAction; runAt: string },
  actor: AdminUser,
  now: Date = new Date(),
): Promise<{ id: string }> {
  assertCan(actor, 'schedule.manage');
  const docId = assertDocId(input.docId);
  if (!(SCHEDULABLE_TYPES as readonly string[]).includes(input.docType)) throw new Error('Bu içerik türü planlanamaz.');
  if (input.action !== 'publish' && input.action !== 'unpublish') throw new Error('Geçersiz işlem.');
  const problem = validateRunAt(input.runAt, now);
  if (problem) throw new Error(problem);
  const runAt = new Date(input.runAt).toISOString();

  const client = adminClient();
  const found = await client.fetch<{
    published: Record<string, unknown> | null;
    draft: Record<string, unknown> | null;
    pending: { _id: string }[];
  }>(
    `{
      "published": *[_id == $id][0],
      "draft": *[_id == $draftId][0],
      "pending": *[_type == "adminSchedule" && docId == $id && action == $action && status == "pending"]{_id}
    }`,
    { id: docId, draftId: toDraftId(docId), action: input.action },
  );
  const doc = found.draft ?? found.published;
  if (!doc) throw new Error('Belge bulunamadı.');
  if (doc._type !== input.docType) throw new Error('Belge türü uyuşmuyor.');
  if (input.action === 'publish' && !found.draft) throw new Error('Yayınlanacak bir taslak yok.');
  if (input.action === 'unpublish' && !found.published) throw new Error('Belge yayında değil.');

  const id = `admin.schedule.${randomUUID()}`;
  const label = docLabel(doc, input.docType);
  const tx = client.transaction();
  for (const old of found.pending ?? []) {
    tx.patch(old._id, (p) => p.set({ status: 'cancelled' }));
  }
  tx.create({
    _id: id,
    _type: 'adminSchedule',
    docId,
    docType: input.docType,
    label,
    action: input.action,
    runAt,
    status: 'pending',
    createdAt: now.toISOString(),
    createdBy: { id: actor.id, name: actor.name },
  });
  await tx.commit({ visibility: 'sync' });
  logActivity(actor, {
    action: 'schedule_create',
    targetId: docId,
    targetType: input.docType,
    label,
    detail: `${input.action === 'publish' ? 'Yayınla' : 'Yayından kaldır'} · ${runAt}`,
  });
  return { id };
}

export async function cancelSchedule(id: string, actor: AdminUser): Promise<void> {
  assertCan(actor, 'schedule.manage');
  const sid = assertPrivateId(id, 'admin.schedule.');
  const client = adminClient();
  const doc = await client.fetch<ScheduleDoc | null>(`*[_id == $id && _type == "adminSchedule"][0]`, { id: sid });
  if (!doc) throw new Error('Plan bulunamadı.');
  if (doc.status !== 'pending') throw new Error('Yalnızca bekleyen planlar iptal edilebilir.');
  try {
    await client.patch(sid).ifRevisionId(doc._rev).set({ status: 'cancelled' }).commit({ visibility: 'sync' });
  } catch (err) {
    if (isConflict(err)) throw new Error('Plan az önce değişti, sayfayı yenileyin.');
    throw err;
  }
  logActivity(actor, {
    action: 'schedule_cancel',
    targetId: doc.docId,
    targetType: doc.docType,
    label: doc.label,
  });
}

/* ── reads ───────────────────────────────────────────────────────────────── */

export async function listSchedules(opts: { status?: ScheduleTab | 'all'; limit?: number } = {}): Promise<ScheduleRow[]> {
  const limit = Math.min(Math.max(opts.limit ?? 300, 1), 500);
  const statuses =
    !opts.status || opts.status === 'all'
      ? null
      : opts.status === 'pending'
        ? ['pending', 'running']
        : [opts.status];
  const docs = await adminClient().fetch<ScheduleDoc[]>(
    `*[_type == "adminSchedule" && _id in path("admin.**") && ($statuses == null || status in $statuses)] | order(runAt desc)[0...$limit]`,
    { statuses, limit },
  );
  const rows = docs.map(toRow);
  // Waiting items: soonest first; everything else: newest first.
  return rows.sort((a, b) => {
    const pa = tabOfStatus(a.status) === 'pending';
    const pb = tabOfStatus(b.status) === 'pending';
    if (pa !== pb) return pa ? -1 : 1;
    return pa ? a.runAt.localeCompare(b.runAt) : b.runAt.localeCompare(a.runAt);
  });
}

export async function getCronTimes(): Promise<{ lastCronAt?: string; lastSweepAt?: string }> {
  try {
    const doc = await adminClient().fetch<{ lastCronAt?: string; lastSweepAt?: string } | null>(
      `*[_id == "admin.cron"][0]{lastCronAt, lastSweepAt}`,
    );
    return { lastCronAt: doc?.lastCronAt, lastSweepAt: doc?.lastSweepAt };
  } catch {
    return {};
  }
}

/* ── execution ───────────────────────────────────────────────────────────── */

/**
 * Claim one item (revision-guarded) and run it. Returns 'skipped' when another
 * invocation owns it, otherwise 'done' | 'failed'. Never throws.
 */
export async function claimAndRun(
  item: ScheduleDoc,
  now: Date,
  actor: Actor = SYSTEM_ACTOR,
): Promise<'done' | 'failed' | 'skipped'> {
  const client = adminClient();
  try {
    await client
      .patch(item._id)
      .ifRevisionId(item._rev)
      .set({ status: 'running', runStartedAt: now.toISOString() })
      .commit({ visibility: 'sync' });
  } catch (err) {
    if (isConflict(err)) return 'skipped';
    console.error('[admin/schedule] claim failed', err instanceof Error ? err.message : 'unknown');
    return 'skipped';
  }

  let problem: string | null = null;
  try {
    if (item.action === 'publish') {
      // Same validator as the manual and bulk publish (required fields, slug / pageKey uniqueness).
      const problems = await publishProblemsFor(item.docType, item.docId);
      if (problems.length) problem = clip(problems.join(' '));
      if (!problem) await publishDocument(item.docId, item.docType, actor);
    } else {
      await unpublishDocument(item.docId, item.docType, actor);
    }
  } catch (err) {
    problem = errText(err);
  }

  try {
    if (problem) {
      await client.patch(item._id).set({ status: 'failed', error: problem, executedAt: new Date().toISOString() }).commit();
    } else {
      await client.patch(item._id).set({ status: 'done', executedAt: new Date().toISOString() }).unset(['error']).commit();
    }
  } catch (err) {
    console.error('[admin/schedule] status write failed', err instanceof Error ? err.message : 'unknown');
  }
  logActivity(actor, {
    action: problem ? 'schedule_fail' : 'schedule_run',
    targetId: item.docId,
    targetType: item.docType,
    label: item.label,
    ...(problem ? { detail: problem } : {}),
  });
  return problem ? 'failed' : 'done';
}

/** Run everything that is due (pending past its time, or stuck running > 10 min). Never throws. */
export async function runDueSchedules(now: Date): Promise<{ ran: number; failed: number }> {
  const result = { ran: 0, failed: 0 };
  try {
    const stale = new Date(now.getTime() - STALE_MS).toISOString();
    const items = await adminClient().fetch<ScheduleDoc[]>(
      `*[_type == "adminSchedule" && (status == "pending" && runAt <= $now || status == "running" && runStartedAt < $stale)] | order(runAt asc)[0...${BATCH}]`,
      { now: now.toISOString(), stale },
    );
    for (const item of items ?? []) {
      const outcome = await claimAndRun(item, now);
      if (outcome === 'done') result.ran += 1;
      else if (outcome === 'failed') result.failed += 1;
    }
  } catch (err) {
    console.error('[admin/schedule] sweep failed', err instanceof Error ? err.message : 'unknown');
  }
  return result;
}

/** Run one due item now (schedule.manage). Throws a Turkish message when it cannot. */
export async function runScheduleNow(id: string, actor: AdminUser, now: Date = new Date()): Promise<'done' | 'failed'> {
  assertCan(actor, 'schedule.manage');
  const sid = assertPrivateId(id, 'admin.schedule.');
  const item = await adminClient().fetch<ScheduleDoc | null>(`*[_id == $id && _type == "adminSchedule"][0]`, { id: sid });
  if (!item) throw new Error('Plan bulunamadı.');
  if (item.status !== 'pending') throw new Error('Yalnızca bekleyen planlar çalıştırılabilir.');
  if (Date.parse(item.runAt) > now.getTime()) throw new Error('Planın zamanı henüz gelmedi.');
  const outcome = await claimAndRun(item, now, actor);
  if (outcome === 'skipped') throw new Error('Plan başka bir işlem tarafından çalıştırılıyor.');
  return outcome;
}
