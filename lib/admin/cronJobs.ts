import 'server-only';

import { after } from 'next/server';

import { pruneActivity } from './activity';
import { adminClient } from './client';
import { purgeStaleLocks } from './locks';
import { purgeStaleReviews } from './review';
import { purgeLoginGuards } from './loginGuard';
import { purgeTrashedMessages } from './messages';
import { runDueSchedules } from './schedule';
import { runDueSocial } from './social';
import { refreshDueTokens } from './socialAccounts';
import { purgeOrphanVideos } from './socialBlob';
import { purgeShareLinks } from './share';
import { purgeExpiredTrash } from './trashCore';
import { purgeTransfers } from '@/lib/transfer/store';

/**
 * Housekeeping. `/api/admin-cron` (Vercel cron, Bearer CRON_SECRET) runs every
 * job once; `maybeSweep()` runs only the due schedules opportunistically
 * while somebody uses the panel (at most once a minute per instance).
 * State lives in `admin.cron` (type adminCronState).
 */

export const CRON_STATE_ID = 'admin.cron';
export const SWEEP_INTERVAL_MS = 60_000;

const errorText = (err: unknown) => `hata: ${err instanceof Error ? err.message.slice(0, 120) : 'bilinmeyen'}`;

async function writeCronState(fields: Record<string, string>): Promise<void> {
  const client = adminClient();
  await client.createIfNotExists({ _id: CRON_STATE_ID, _type: 'adminCronState' });
  await client.patch(CRON_STATE_ID).set(fields).commit({ visibility: 'async' });
}

/** Every job in its own try/catch; returns counts (or an error text per job). */
export async function runAllJobs(now: Date): Promise<Record<string, number | string>> {
  const result: Record<string, number | string> = {};
  const jobs: [string, () => Promise<void>][] = [
    [
      'schedules',
      async () => {
        const r = await runDueSchedules(now);
        result.schedules = r.ran;
        result.schedulesFailed = r.failed;
      },
    ],
    [
      'social',
      async () => {
        const r = await runDueSocial(now);
        result.social = r.published;
        result.socialFailed = r.failed;
        result.socialManual = r.manual;
      },
    ],
    [
      'instagramTokens',
      async () => {
        const r = await refreshDueTokens(now);
        result.instagramTokens = r.refreshed;
        result.instagramTokensFailed = r.failed;
      },
    ],
    ['instagramVideos', async () => void (result.instagramVideos = await purgeOrphanVideos(now))],
    ['trash', async () => void (result.trash = await purgeExpiredTrash(now))],
    ['activity', async () => void (result.activity = await pruneActivity(now))],
    ['guards', async () => void (result.guards = await purgeLoginGuards(now))],
    ['messages', async () => void (result.messages = await purgeTrashedMessages(now))],
    ['shares', async () => void (result.shares = await purgeShareLinks(now))],
    ['locks', async () => void (result.locks = await purgeStaleLocks(now))],
    ['reviews', async () => void (result.reviews = await purgeStaleReviews())],
    ['transfers', async () => void (result.transfers = await purgeTransfers(now))],
  ];
  for (const [name, job] of jobs) {
    try {
      await job();
    } catch (err) {
      result[name] = errorText(err);
      console.error(`[admin/cron] ${name} failed`, err instanceof Error ? err.message : 'unknown');
    }
  }
  try {
    await writeCronState({ lastCronAt: now.toISOString(), lastResult: JSON.stringify(result).slice(0, 1000) });
  } catch (err) {
    console.error('[admin/cron] state write failed', err instanceof Error ? err.message : 'unknown');
  }
  return result;
}

let lastSweep = 0;

/** Test hook: forget the in-memory throttle. */
export function resetSweepThrottle(): void {
  lastSweep = 0;
}

async function sweep(): Promise<void> {
  const now = new Date();
  try {
    await runDueSchedules(now);
  } catch (err) {
    console.error('[admin/cron] sweep failed', err instanceof Error ? err.message : 'unknown');
  }
  try {
    await runDueSocial(now);
  } catch (err) {
    console.error('[admin/cron] social sweep failed', err instanceof Error ? err.message : 'unknown');
  }
  try {
    await writeCronState({ lastSweepAt: now.toISOString() });
  } catch (err) {
    console.error('[admin/cron] sweep state write failed', err instanceof Error ? err.message : 'unknown');
  }
}

/**
 * Runs due schedules after the response, at most once per SWEEP_INTERVAL_MS
 * per server instance. Fire-and-forget: never throws, never blocks.
 */
export function maybeSweep(): void {
  const now = Date.now();
  if (now - lastSweep < SWEEP_INTERVAL_MS) return;
  lastSweep = now;
  try {
    after(sweep);
  } catch {
    // Outside a request scope: skip (the cron covers it).
  }
}
