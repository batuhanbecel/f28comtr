import { beforeEach, describe, expect, it, vi } from 'vitest';

const fetchMock = vi.fn();
const createIfNotExistsMock = vi.fn();
const commitMock = vi.fn();
const insertMock = vi.fn();
const patchMock = vi.fn();

vi.mock('@/lib/admin/client', () => ({
  adminClient: () => ({
    fetch: fetchMock,
    createIfNotExists: createIfNotExistsMock,
    patch: patchMock,
  }),
}));
vi.mock('next/server', () => ({ after: (fn: () => unknown) => void fn() }));

import {
  ACTIVITY_DETAIL_MAX,
  LOGIN_FAILED_CAP_NOTE,
  LOGIN_FAILED_DAY_CAP,
  admitEntry,
  buildEntry,
  flattenActivity,
  isCapExempt,
  istanbulDay,
  logActivity,
  logDocId,
  maskEmail,
  writeActivity,
} from '@/lib/admin/activity';
import type { ActivityEntry } from '@/lib/admin/types';

beforeEach(() => {
  vi.clearAllMocks();
  const chain = { setIfMissing: vi.fn(), insert: insertMock, commit: commitMock };
  chain.setIfMissing.mockReturnValue(chain);
  insertMock.mockReturnValue(chain);
  patchMock.mockReturnValue(chain);
  commitMock.mockResolvedValue({});
  createIfNotExistsMock.mockResolvedValue({});
});

describe('istanbulDay', () => {
  it('uses the Europe/Istanbul calendar date (UTC+3)', () => {
    expect(istanbulDay(new Date('2026-12-05T20:59:00Z'))).toBe('2026-12-05');
    expect(istanbulDay(new Date('2026-12-05T21:00:00Z'))).toBe('2026-12-06');
    expect(istanbulDay(new Date('2026-01-01T00:30:00Z'))).toBe('2026-01-01');
    expect(logDocId('2026-12-05')).toBe('admin.log.2026-12-05');
  });
});

describe('buildEntry', () => {
  const actor = { id: 'admin.user.x', name: 'Ayşe' };
  it('truncates detail to 300 chars and drops empty fields', () => {
    const e = buildEntry(
      actor,
      { action: 'publish', detail: 'x'.repeat(500), label: '  ', targetId: 'aiWork-1' },
      new Date('2026-12-05T10:00:00Z'),
      'k1',
    );
    expect(e.detail).toHaveLength(ACTIVITY_DETAIL_MAX);
    expect(e.detail?.endsWith('…')).toBe(true);
    expect(e).not.toHaveProperty('label');
    expect(e).toMatchObject({ _key: 'k1', at: '2026-12-05T10:00:00.000Z', actor, action: 'publish', targetId: 'aiWork-1' });
  });

  it('keeps only the actor id and name (no other user fields)', () => {
    const user = { id: 'owner', name: 'Sahip', email: null, role: 'owner', isOwner: true, mustChangePassword: false };
    const e = buildEntry(user, { action: 'login' });
    expect(e.actor).toEqual({ id: 'owner', name: 'Sahip' });
  });
});

describe('helpers', () => {
  it('exempts logins and user/password events from the daily cap', () => {
    expect(isCapExempt('login')).toBe(true);
    expect(isCapExempt('user_create')).toBe(true);
    expect(isCapExempt('password_reset')).toBe(true);
    expect(isCapExempt('login_failed')).toBe(false);
    expect(isCapExempt('publish')).toBe(false);
    for (const a of ['trash', 'purge', 'restore', 'unpublish', 'revision_restore', 'media_delete', 'message_delete', 'bulk_publish', 'bulk_trash'] as const) {
      expect(isCapExempt(a)).toBe(true);
    }
  });

  it('masks e-mails', () => {
    expect(maskEmail('ayse@example.com')).toBe('a***@example.com');
    expect(maskEmail('nope')).toBe('n***');
  });

  it('flattens, filters and sorts newest first', () => {
    const mk = (at: string, action: ActivityEntry['action'], actorId = 'a'): ActivityEntry => ({
      _key: at,
      at,
      action,
      actor: { id: actorId, name: actorId },
    });
    const days = [
      { entries: [mk('2026-12-05T10:00:00Z', 'publish'), mk('2026-12-05T12:00:00Z', 'trash', 'b')] },
      { entries: [mk('2026-12-04T09:00:00Z', 'publish')] },
      { entries: null },
    ];
    expect(flattenActivity(days).map((e) => e.at)).toEqual([
      '2026-12-05T12:00:00Z',
      '2026-12-05T10:00:00Z',
      '2026-12-04T09:00:00Z',
    ]);
    expect(flattenActivity(days, { actorId: 'b' })).toHaveLength(1);
    expect(flattenActivity(days, { action: 'publish', limit: 1 }).map((e) => e.at)).toEqual(['2026-12-05T10:00:00Z']);
  });
});

describe('admitEntry', () => {
  const e = (action: 'login_failed' | 'publish' | 'trash') => buildEntry({ id: 'a', name: 'a' }, { action, detail: 'd' });
  it('caps failed logins separately and notes the last one', () => {
    expect(admitEntry(e('login_failed'), { content: 5000, failed: 0 })).not.toBeNull();
    expect(admitEntry(e('login_failed'), { content: 0, failed: LOGIN_FAILED_DAY_CAP - 1 })?.detail).toBe(LOGIN_FAILED_CAP_NOTE);
    expect(admitEntry(e('login_failed'), { content: 0, failed: LOGIN_FAILED_DAY_CAP })).toBeNull();
  });
  it('drops non-exempt content past the cap but keeps destructive actions', () => {
    expect(admitEntry(e('publish'), { content: 1000, failed: 0 })).toBeNull();
    expect(admitEntry(e('trash'), { content: 1000, failed: 0 })).not.toBeNull();
    expect(admitEntry(e('publish'), { content: 999, failed: 5000 })).not.toBeNull();
  });
});

describe('writeActivity / logActivity (mocked client)', () => {
  it('creates the day doc and appends the entry', async () => {
    fetchMock.mockResolvedValue({ content: 3, failed: 0 });
    const entry = buildEntry({ id: 'owner', name: 'Sahip' }, { action: 'publish' }, new Date('2026-12-05T10:00:00Z'), 'k');
    await writeActivity(entry);
    expect(createIfNotExistsMock).toHaveBeenCalledWith({
      _id: 'admin.log.2026-12-05',
      _type: 'adminLogDay',
      day: '2026-12-05',
      entries: [],
    });
    expect(patchMock).toHaveBeenCalledWith('admin.log.2026-12-05');
    expect(insertMock).toHaveBeenCalledWith('after', 'entries[-1]', [entry]);
  });

  it('skips non-exempt entries once the day holds 1000', async () => {
    fetchMock.mockResolvedValue({ content: 1000, failed: 0 });
    await writeActivity(buildEntry({ id: 'owner', name: 'Sahip' }, { action: 'publish' }));
    expect(createIfNotExistsMock).not.toHaveBeenCalled();
    await writeActivity(buildEntry({ id: 'owner', name: 'Sahip' }, { action: 'login' }));
    expect(createIfNotExistsMock).toHaveBeenCalledTimes(1);
  });

  it('keeps failed logins out of the content budget', async () => {
    fetchMock.mockResolvedValue({ content: 10, failed: LOGIN_FAILED_DAY_CAP });
    await writeActivity(buildEntry({ id: 'unknown', name: 'x' }, { action: 'login_failed' }));
    expect(createIfNotExistsMock).not.toHaveBeenCalled();
    await writeActivity(buildEntry({ id: 'owner', name: 'Sahip' }, { action: 'publish' }));
    expect(createIfNotExistsMock).toHaveBeenCalledTimes(1);
  });

  it('never throws when Sanity fails', async () => {
    fetchMock.mockRejectedValue(new Error('network'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(writeActivity(buildEntry({ id: 'x', name: 'x' }, { action: 'publish' }))).resolves.toBeUndefined();
    expect(() => logActivity({ id: 'x', name: 'x' }, { action: 'trash' })).not.toThrow();
    spy.mockRestore();
  });
});
