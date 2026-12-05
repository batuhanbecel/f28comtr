import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

import { runAllJobs } from '@/lib/admin/cronJobs';

/**
 * Daily housekeeping for /admin (vercel.json cron, 03:00 UTC): due schedules,
 * expired trash, old activity days, login guards, trashed messages. Outside
 * the proxy admin gate; authorized only by `Authorization: Bearer <CRON_SECRET>`
 * (Vercel sends it automatically when CRON_SECRET is set).
 */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Per-process key: both sides are HMAC'd so the comparison is constant-time and length-independent.
const COMPARE_KEY = randomBytes(32);
const digest = (value: string) => createHmac('sha256', COMPARE_KEY).update(value).digest();

const NO_STORE = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' };

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) {
    return Response.json({ error: 'CRON_SECRET tanımlı değil' }, { status: 503, headers: NO_STORE });
  }
  const given = request.headers.get('authorization') ?? '';
  if (!timingSafeEqual(digest(given), digest(`Bearer ${secret}`))) {
    return Response.json({ error: 'Yetkisiz' }, { status: 401, headers: NO_STORE });
  }
  const result = await runAllJobs(new Date());
  return Response.json({ ok: true, result }, { headers: NO_STORE });
}
