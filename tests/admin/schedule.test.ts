// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { makeClient } from './sanityMock';

const mock = makeClient();
vi.mock('@/lib/admin/client', () => ({ adminClient: () => mock.client, hasWriteToken: () => true }));

const logActivity = vi.fn();
vi.mock('@/lib/admin/activity', () => ({ logActivity: (...a: unknown[]) => logActivity(...a), SYSTEM_ACTOR: { id: 'system', name: 'Zamanlayıcı' } }));

const publishDocument = vi.fn(async () => undefined);
const unpublishDocument = vi.fn(async () => undefined);
vi.mock('@/lib/admin/docs', () => ({
  assertDocId: (id: unknown) => {
    if (typeof id !== 'string' || !id || id.startsWith('admin.') || id.includes('..')) throw new Error('Geçersiz belge kimliği');
    return id;
  },
  assertPrivateId: (id: string) => id,
  toDraftId: (id: string) => `drafts.${id}`,
  docLabel: (d: { title?: string }) => d.title ?? 'x',
  publishDocument: (...a: unknown[]) => (publishDocument as (...x: unknown[]) => Promise<void>)(...a),
  unpublishDocument: (...a: unknown[]) => (unpublishDocument as (...x: unknown[]) => Promise<void>)(...a),
}));

const aiWorkPublishProblems = vi.fn(async (): Promise<string[]> => []);
vi.mock('@/lib/admin/aiWorks', () => ({ aiWorkPublishProblems: (...a: unknown[]) => (aiWorkPublishProblems as (...x: unknown[]) => Promise<string[]>)(...a) }));

import { createSchedule, runDueSchedules } from '@/lib/admin/schedule';
import {
  groupByIstanbulDay,
  isoToIstanbulLocal,
  isScheduleView,
  istanbulLocalToIso,
  istanbulMonth,
  istanbulTime,
  monthGrid,
  monthLabel,
  parseMonth,
  shiftMonth,
  validateRunAt,
  type ScheduleRow,
} from '@/lib/admin/schedule.shared';

const NOW = new Date('2026-12-05T10:00:00.000Z');
const item = (over: Record<string, unknown> = {}) => ({
  _id: 'admin.schedule.a',
  _rev: 'r1',
  docId: 'w1',
  docType: 'aiWork',
  label: 'Marka',
  action: 'publish',
  runAt: '2026-12-05T09:00:00.000Z',
  status: 'pending',
  ...over,
});

beforeEach(() => {
  mock.client.fetch.mockReset();
  mock.patches.length = 0;
  mock.transactions.length = 0;
  logActivity.mockClear();
  publishDocument.mockClear();
  unpublishDocument.mockClear();
  aiWorkPublishProblems.mockReset();
  aiWorkPublishProblems.mockResolvedValue([]);
});

describe('time helpers', () => {
  it('converts Istanbul wall time to UTC', () => {
    expect(istanbulLocalToIso('2026-12-24T09:00')).toBe('2026-12-24T06:00:00.000Z');
    expect(istanbulLocalToIso('nope')).toBe('');
  });
  it('round-trips', () => {
    expect(isoToIstanbulLocal('2026-12-24T06:00:00.000Z')).toBe('2026-12-24T09:00');
  });
  it('validates the window', () => {
    expect(validateRunAt(new Date(NOW.getTime() + 60_000).toISOString(), NOW)).toBe('Zaman en az 2 dakika sonrası olmalı.');
    expect(validateRunAt(new Date(NOW.getTime() + 3 * 60_000).toISOString(), NOW)).toBeNull();
    expect(validateRunAt(new Date(NOW.getTime() + 400 * 86_400_000).toISOString(), NOW)).not.toBeNull();
    expect(validateRunAt('bad', NOW)).not.toBeNull();
  });
});

describe('runDueSchedules', () => {
  it('claims with ifRevisionId, publishes and marks done', async () => {
    mock.client.fetch.mockResolvedValueOnce([item()]);
    const res = await runDueSchedules(NOW);
    expect(res).toEqual({ ran: 1, failed: 0 });
    expect(mock.patches[0].patch.ops[0]).toEqual(['ifRevisionId', 'r1']);
    expect(mock.patches[0].patch.ops[1]).toEqual(['set', expect.objectContaining({ status: 'running' })]);
    expect(publishDocument).toHaveBeenCalledTimes(1);
    expect(mock.patches[1].patch.ops).toContainEqual(['set', expect.objectContaining({ status: 'done' })]);
    expect(logActivity).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'schedule_run' }));
  });

  it('skips on a 409 so a double invocation cannot publish twice', async () => {
    mock.client.fetch.mockResolvedValueOnce([item()]);
    const orig = mock.client.patch;
    mock.client.patch = ((id: string) => {
      const p = orig(id);
      p.commit.mockRejectedValueOnce(Object.assign(new Error('conflict'), { statusCode: 409 }));
      return p;
    }) as typeof orig;
    const res = await runDueSchedules(NOW);
    mock.client.patch = orig;
    expect(res).toEqual({ ran: 0, failed: 0 });
    expect(publishDocument).not.toHaveBeenCalled();
  });

  it('marks failed when aiWorkPublishProblems reports problems', async () => {
    mock.client.fetch.mockResolvedValueOnce([item()]);
    aiWorkPublishProblems.mockResolvedValueOnce(['Marka zorunlu.']);
    const res = await runDueSchedules(NOW);
    expect(res).toEqual({ ran: 0, failed: 1 });
    expect(publishDocument).not.toHaveBeenCalled();
    expect(mock.patches[1].patch.ops).toContainEqual(['set', expect.objectContaining({ status: 'failed', error: 'Marka zorunlu.' })]);
    expect(logActivity).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'schedule_fail' }));
  });

  it('runs unpublish via unpublishDocument and records errors', async () => {
    mock.client.fetch.mockResolvedValueOnce([item({ action: 'unpublish', docType: 'photographer' })]);
    unpublishDocument.mockRejectedValueOnce(new Error('Önce şu yerlerden kaldırın: X.'));
    const res = await runDueSchedules(NOW);
    expect(res.failed).toBe(1);
    expect(mock.patches[1].patch.ops).toContainEqual(['set', expect.objectContaining({ status: 'failed' })]);
  });

  it('never throws when the fetch fails', async () => {
    mock.client.fetch.mockRejectedValueOnce(new Error('network'));
    await expect(runDueSchedules(NOW)).resolves.toEqual({ ran: 0, failed: 0 });
  });
});

describe('createSchedule', () => {
  const admin = { id: 'owner', name: 'Sahip', email: null, role: 'owner', isOwner: true, mustChangePassword: false } as never;
  it('rejects a time that is too close', async () => {
    await expect(
      createSchedule({ docId: 'w1', docType: 'aiWork', action: 'publish', runAt: NOW.toISOString() }, admin, NOW),
    ).rejects.toThrow('Zaman en az 2 dakika sonrası olmalı.');
  });
  it('replaces a pending schedule in the same transaction', async () => {
    mock.client.fetch.mockResolvedValueOnce({
      published: null,
      draft: { _type: 'aiWork', title: 'T' },
      pending: [{ _id: 'admin.schedule.old' }],
    });
    const runAt = new Date(NOW.getTime() + 3_600_000).toISOString();
    const { id } = await createSchedule({ docId: 'w1', docType: 'aiWork', action: 'publish', runAt }, admin, NOW);
    expect(id.startsWith('admin.schedule.')).toBe(true);
    const ops = mock.transactions[0].ops.map((o) => o[0]);
    expect(ops).toEqual(['patch', 'create']);
    expect(mock.transactions[0].commit).toHaveBeenCalledTimes(1);
  });
  it('refuses publish without a draft', async () => {
    mock.client.fetch.mockResolvedValueOnce({ published: { _type: 'aiWork' }, draft: null, pending: [] });
    const runAt = new Date(NOW.getTime() + 3_600_000).toISOString();
    await expect(createSchedule({ docId: 'w1', docType: 'aiWork', action: 'publish', runAt }, admin, NOW)).rejects.toThrow('taslak');
  });
});

describe('calendar helpers', () => {
  it('validates the view and month params', () => {
    expect(isScheduleView('calendar')).toBe(true);
    expect(isScheduleView('grid')).toBe(false);
    expect(parseMonth('2026-12')).toBe('2026-12');
    expect(parseMonth('2026-13')).toBeNull();
    expect(parseMonth('1999-01')).toBeNull();
    expect(parseMonth('2026-1')).toBeNull();
    expect(parseMonth(['2026-12'])).toBeNull();
  });

  it('uses the Istanbul calendar for the current month', () => {
    // 22:30 UTC on 31 Dec is already 1 Jan in Istanbul (UTC+3).
    expect(istanbulMonth(new Date('2026-12-31T22:30:00.000Z'))).toBe('2027-01');
    expect(istanbulMonth(NOW)).toBe('2026-12');
  });

  it('shifts months across years and labels them in Turkish', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(monthLabel('2026-12')).toBe('Aralık 2026');
  });

  it('builds Monday-first weeks padded with neighbouring days', () => {
    const weeks = monthGrid('2026-12'); // 1 Dec 2026 is a Tuesday
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    expect(weeks[0][0]).toEqual({ key: '2026-11-30', day: 30, inMonth: false });
    expect(weeks[0][1]).toEqual({ key: '2026-12-01', day: 1, inMonth: true });
    const days = weeks.flat().filter((d) => d.inMonth);
    expect(days).toHaveLength(31);
    expect(days.at(-1)?.key).toBe('2026-12-31');
    // February 2027 starts on a Monday and fills exactly four weeks.
    expect(monthGrid('2027-02')).toHaveLength(4);
  });

  it('groups by Istanbul day, sorted by time, without cancelled plans', () => {
    const row = (id: string, runAt: string, status: ScheduleRow['status'] = 'pending') =>
      ({ id, runAt, status, docId: 'w1', docType: 'aiWork', label: 'x', action: 'publish' }) as ScheduleRow;
    const map = groupByIstanbulDay([
      row('late', '2026-12-05T20:00:00.000Z'), // 23:00 Istanbul, still the 5th
      row('next', '2026-12-05T21:30:00.000Z'), // 00:30 on the 6th
      row('early', '2026-12-05T06:00:00.000Z'),
      row('gone', '2026-12-05T07:00:00.000Z', 'cancelled'),
    ]);
    expect(map.get('2026-12-05')?.map((r) => r.id)).toEqual(['early', 'late']);
    expect(map.get('2026-12-06')?.map((r) => r.id)).toEqual(['next']);
    expect(istanbulTime('2026-12-05T21:30:00.000Z')).toBe('00:30');
  });
});
