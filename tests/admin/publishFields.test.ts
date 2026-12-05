import { beforeEach, describe, expect, it, vi } from 'vitest';

import { makeClient } from './sanityMock';

let sanity = makeClient();
const logActivity = vi.fn();
const recordSnapshot = vi.fn(async () => {});

vi.mock('@/lib/admin/client', () => ({ adminClient: () => sanity.client }));
vi.mock('@/lib/admin/activity', () => ({
  logActivity: (...args: unknown[]) => logActivity(...args),
  SYSTEM_ACTOR: { id: 'system', name: 'Zamanlayıcı' },
}));
vi.mock('@/lib/admin/snapshots', () => ({ recordSnapshot: (...args: unknown[]) => recordSnapshot(...(args as [])) }));
vi.mock('next/server', () => ({ after: (fn: () => unknown) => void fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

import { mergePublishedFields, publishFields } from '@/lib/admin/docs';

const user = { id: 'admin.user.11111111-2222-4333-8444-555555555555', name: 'Ayşe' };

const published = {
  _id: 'productionPageCopy',
  _type: 'productionPageCopy',
  _rev: 'p1',
  _updatedAt: '2026-01-01',
  heroTitle: 'Eski başlık',
  selectedWorks: [{ _ref: 'a' }],
  legacy: 'x',
};
const draft = {
  _id: 'drafts.productionPageCopy',
  _type: 'productionPageCopy',
  _rev: 'd1',
  heroTitle: 'Yeni başlık',
  selectedWorks: [{ _ref: 'a' }, { _ref: 'b' }],
};

beforeEach(() => {
  sanity = makeClient();
  vi.clearAllMocks();
});

describe('mergePublishedFields', () => {
  it('only: copies just the chosen field and keeps the rest of the published doc', () => {
    const m = mergePublishedFields(published, draft, { only: ['selectedWorks'] });
    expect(m.set).toEqual({ selectedWorks: [{ _ref: 'a' }, { _ref: 'b' }] });
    expect(m.unset).toEqual([]);
    expect(m.next).toEqual({
      _id: 'productionPageCopy',
      _type: 'productionPageCopy',
      heroTitle: 'Eski başlık',
      selectedWorks: [{ _ref: 'a' }, { _ref: 'b' }],
      legacy: 'x',
    });
    expect(m.draftNowEqual).toBe(false);
  });

  it('except: publishes everything but the excluded field and unsets fields removed in the draft', () => {
    const m = mergePublishedFields(published, draft, { except: ['selectedWorks'] });
    expect(m.set).toEqual({ heroTitle: 'Yeni başlık' });
    expect(m.unset).toEqual(['legacy']);
    expect(m.next).not.toHaveProperty('legacy');
    expect(m.next.selectedWorks).toEqual([{ _ref: 'a' }]);
    expect(m.draftNowEqual).toBe(false);
  });

  it('reports draftNowEqual when nothing unpublished remains (meta keys ignored)', () => {
    const m = mergePublishedFields({ ...published, legacy: undefined }, { ...draft, legacy: undefined }, {});
    expect(m.draftNowEqual).toBe(true);
    const same = mergePublishedFields(published, { ...published, _id: draft._id, _rev: 'zz' }, { only: ['heroTitle'] });
    expect(same.set).toEqual({});
    expect(same.unset).toEqual([]);
    expect(same.draftNowEqual).toBe(true);
  });

  it('builds a fresh published doc when there is none', () => {
    const m = mergePublishedFields(null, draft, { only: ['heroTitle'] });
    expect(m.next).toEqual({ _id: 'productionPageCopy', _type: 'productionPageCopy', heroTitle: 'Yeni başlık' });
    expect(m.set).toEqual({ heroTitle: 'Yeni başlık' });
    expect(m.draftNowEqual).toBe(false);
  });
});

describe('publishFields', () => {
  it('patches only the selected field and keeps the draft while it still differs', async () => {
    sanity.client.fetch.mockResolvedValueOnce({ published, draft });
    await publishFields('productionPageCopy', 'productionPageCopy', { only: ['selectedWorks'] }, user);
    const ops = sanity.transactions[0].ops;
    expect(ops).toEqual([
      ['patch', 'drafts.productionPageCopy', [['ifRevisionId', 'd1']]],
      [
        'patch',
        'productionPageCopy',
        [
          ['ifRevisionId', 'p1'],
          ['set', { selectedWorks: [{ _ref: 'a' }, { _ref: 'b' }] }],
        ],
      ],
    ]);
    expect(logActivity).toHaveBeenCalledWith(user, expect.objectContaining({ action: 'publish', detail: 'Alanlar: selectedWorks' }));
    expect(recordSnapshot).toHaveBeenCalledTimes(1);
  });

  it('deletes the draft when the publish leaves nothing unpublished', async () => {
    const d = { ...draft, legacy: 'x' };
    sanity.client.fetch.mockResolvedValueOnce({ published, draft: d });
    await publishFields('productionPageCopy', 'productionPageCopy', {}, user);
    const ops = sanity.transactions[0].ops;
    expect(ops.at(-1)).toEqual(['delete', 'drafts.productionPageCopy']);
  });

  it('creates the published doc when missing', async () => {
    sanity.client.fetch.mockResolvedValueOnce({ published: null, draft });
    await publishFields('productionPageCopy', 'productionPageCopy', { only: ['heroTitle'] }, user);
    expect(sanity.transactions[0].ops[1]).toEqual([
      'create',
      { _id: 'productionPageCopy', _type: 'productionPageCopy', heroTitle: 'Yeni başlık' },
    ]);
  });

  it('does nothing when the selected fields are already live', async () => {
    sanity.client.fetch.mockResolvedValueOnce({ published, draft: { ...draft, selectedWorks: [{ _ref: 'a' }] } });
    await publishFields('productionPageCopy', 'productionPageCopy', { only: ['selectedWorks'] }, user);
    expect(sanity.transactions).toHaveLength(0);
    expect(logActivity).not.toHaveBeenCalled();
  });

  it('maps a 409 to the Turkish conflict copy and rejects bad input', async () => {
    sanity.client.fetch.mockResolvedValueOnce({ published, draft });
    sanity.state.commitError = Object.assign(new Error('rev mismatch'), { statusCode: 409 });
    await expect(publishFields('productionPageCopy', 'productionPageCopy', { only: ['selectedWorks'] }, user)).rejects.toThrow(
      'Belge başka yerde değişti, yeniden yükleyin.',
    );
    expect(logActivity).not.toHaveBeenCalled();

    await expect(publishFields('productionPageCopy', 'productionPageCopy', { only: ['a b'] }, user)).rejects.toThrow('Geçersiz alan');
    await expect(publishFields('drafts.x', 'x', {}, user)).rejects.toThrow('Geçersiz belge kimliği');

    sanity.client.fetch.mockResolvedValueOnce({ published, draft });
    await expect(publishFields('productionPageCopy', 'homeV2PageCopy', {}, user)).rejects.toThrow('Belge türü uyuşmuyor');
  });
});
