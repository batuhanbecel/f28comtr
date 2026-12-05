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
  isoToIstanbulLocal,
  istanbulLocalToIso,
  validateRunAt,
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
