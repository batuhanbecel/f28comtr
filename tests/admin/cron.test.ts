// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const runAllJobs = vi.fn(async () => ({ schedules: 0, trash: 2 }));
vi.mock('@/lib/admin/cronJobs', () => ({ runAllJobs: (...args: unknown[]) => runAllJobs(...(args as [])) }));

import { GET } from '@/app/api/admin-cron/route';

const SECRET = 'cron-secret-0123456789abcdef';
const call = (auth?: string) =>
  GET(new Request('http://localhost/api/admin-cron', { headers: auth === undefined ? {} : { authorization: auth } }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('CRON_SECRET', SECRET);
});
afterEach(() => vi.unstubAllEnvs());

describe('/api/admin-cron', () => {
  it('fails closed (503) when CRON_SECRET is missing or too short', async () => {
    vi.stubEnv('CRON_SECRET', '');
    expect((await call(`Bearer ${SECRET}`)).status).toBe(503);
    vi.stubEnv('CRON_SECRET', 'short');
    const res = await call('Bearer short');
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'CRON_SECRET tanımlı değil' });
    expect(runAllJobs).not.toHaveBeenCalled();
  });

  it('rejects a missing or wrong bearer token (401) without running jobs', async () => {
    for (const auth of [undefined, '', SECRET, `Bearer ${SECRET}x`, `bearer ${SECRET}`, 'Bearer wrong']) {
      const res = await call(auth);
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: 'Yetkisiz' });
    }
    expect(runAllJobs).not.toHaveBeenCalled();
  });

  it('runs every job with the right token and is never cached', async () => {
    const res = await call(`Bearer ${SECRET}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ ok: true, result: { schedules: 0, trash: 2 } });
    expect(runAllJobs).toHaveBeenCalledTimes(1);
  });
});
