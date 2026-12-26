import { createHash, createHmac } from 'node:crypto';

import { beforeEach, describe, expect, it, vi } from 'vitest';

const drive = vi.hoisted(() => ({
  closeFolder: vi.fn(async (_folder: string, _permission?: string) => undefined),
  createTransferFolder: vi.fn(async () => 'folder1'),
  listTransferFiles: vi.fn(),
  openUpload: vi.fn(async () => 'https://upload'),
  restoreFolder: vi.fn(async () => true),
  shareFolder: vi.fn(async () => 'perm1'),
  uploadState: vi.fn(),
}));
const db = vi.hoisted(() => ({ fetch: vi.fn(), create: vi.fn(), delete: vi.fn(), set: vi.fn(), unset: vi.fn() }));

vi.mock('@/lib/transfer/drive', () => drive);
vi.mock('@/lib/admin/activity', () => ({ logActivity: vi.fn() }));
vi.mock('@/lib/admin/client', () => ({
  adminClient: () => ({
    fetch: db.fetch,
    create: db.create,
    delete: db.delete,
    patch: (id: string) => ({
      set: (v: unknown) => ({
        commit: async () => db.set(id, v),
        unset: (keys: string[]) => ({ commit: async () => (db.set(id, v), db.unset(keys)) }),
      }),
    }),
  }),
}));

import { getAdminConfig } from '@/lib/admin/session';
import {
  createTransfer,
  deleteTransfer,
  finishTransfer,
  isUnlocked,
  purgeTransfers,
  resolveTransfer,
  startUpload,
  transferToken,
  unlockValue,
  updateTransfer,
  type TransferDoc,
} from '@/lib/transfer/store';

const ID = 'admin.transfer.11111111-2222-4333-8444-555555555555';
const NOW = new Date('2026-06-01T10:00:00Z');
const sender = { id: 'admin.user.a', name: 'Ece', role: 'sender' as const };
const other = { id: 'admin.user.b', name: 'Can', role: 'editor' as const };
const admin = { id: 'admin.user.c', name: 'Ada', role: 'admin' as const };
const input = { title: 'İş', message: '', days: 7, password: '', recipients: [], files: [{ name: 'a.jpg', size: 10, mime: 'image/jpeg' }] };

const doc = (over: Partial<TransferDoc> = {}): TransferDoc => ({
  _id: ID,
  _type: 'adminTransfer',
  status: 'uploading',
  title: 'İş',
  message: '',
  files: [{ _key: 'f0', name: 'a.jpg', size: 10, mime: 'image/jpeg' }],
  totalSize: 10,
  folderId: 'folder1',
  tokenHash: createHash('sha256').update(transferToken(ID)).digest('hex'),
  recipients: [],
  days: 7,
  createdBy: { id: sender.id, name: sender.name },
  createdAt: NOW.toISOString(),
  expiresAt: '2026-06-08T10:00:00.000Z',
  downloads: 0,
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('ADMIN_SESSION_SECRET', 's'.repeat(40));
  vi.stubEnv('ADMIN_PASSWORD', 'p'.repeat(20));
});

describe('sending', () => {
  it('a send-only employee creates a transfer; only hashes are stored', async () => {
    const { id, keys, token } = await createTransfer({ ...input, password: 'gizli123' }, sender, NOW);
    expect(keys).toEqual(['f0']);
    expect(token).toBe(transferToken(id));
    const saved = db.create.mock.calls[0][0] as TransferDoc;
    expect(saved.tokenHash).toBe(createHash('sha256').update(transferToken(id)).digest('hex'));
    expect(JSON.stringify(saved)).not.toContain('gizli123');
    expect(JSON.stringify(saved)).not.toContain(transferToken(id));
  });

  it('removes the Drive folder when the record cannot be saved', async () => {
    db.create.mockRejectedValueOnce(new Error('down'));
    await expect(createTransfer(input, sender, NOW)).rejects.toThrow('down');
    expect(drive.closeFolder).toHaveBeenCalledWith('folder1');
  });

  it("nobody but a manager touches someone else's transfer", async () => {
    db.fetch.mockResolvedValue(doc());
    await expect(startUpload(ID, 'f0', 'https://x', other)).rejects.toThrow('bulunamadı');
    await expect(deleteTransfer(ID, other)).rejects.toThrow('bulunamadı');
    expect(drive.closeFolder).not.toHaveBeenCalled();
    await deleteTransfer(ID, admin);
    expect(db.delete).toHaveBeenCalledWith(ID);
  });

  it('is not shared until Drive holds every file at its full size', async () => {
    db.fetch.mockResolvedValue(doc());
    drive.listTransferFiles.mockResolvedValueOnce([{ id: 'd1', key: 'f0', size: 9 }]);
    await expect(finishTransfer(ID, sender, NOW)).rejects.toThrow('eksik');
    expect(drive.shareFolder).not.toHaveBeenCalled();

    drive.listTransferFiles.mockResolvedValueOnce([{ id: 'd1', key: 'f0', size: 10 }]);
    const later = new Date('2026-06-02T10:00:00Z');
    const { token } = await finishTransfer(ID, sender, later);
    expect(token).toBe(transferToken(ID));
    expect(db.set).toHaveBeenCalledWith(
      ID,
      expect.objectContaining({ status: 'ready', permissionId: 'perm1', expiresAt: '2026-06-09T10:00:00.000Z' }),
    );
  });
});

describe('links', () => {
  it('are ten letters and digits, with a digit in every one', () => {
    for (let i = 0; i < 500; i++) expect(transferToken(`t${i}`)).toMatch(/^(?=.*\d)[A-Za-z0-9]{10}$/);
  });

  it('keep the long address of an older transfer', async () => {
    const secret = getAdminConfig()!.secret;
    const long = createHmac('sha256', secret).update(`transfer-link:${ID}`, 'utf8').digest('base64url');
    db.fetch.mockResolvedValue(doc({ status: 'ready', tokenHash: createHash('sha256').update(long).digest('hex') }));
    expect((await finishTransfer(ID, sender, NOW)).token).toBe(long);
    expect(await resolveTransfer(long, NOW)).not.toBeNull();
  });
});

describe('receiving', () => {
  it('refuses malformed tokens without a query, and expired transfers', async () => {
    expect(await resolveTransfer('short')).toBeNull();
    expect(db.fetch).not.toHaveBeenCalled();
    db.fetch.mockResolvedValue(doc({ status: 'ready' }));
    expect(await resolveTransfer(transferToken(ID), NOW)).not.toBeNull();
    expect(await resolveTransfer(transferToken(ID), new Date('2026-06-08T10:00:00Z'))).toBeNull();
  });

  it('the unlock cookie works for one transfer and one password only', () => {
    const locked = doc({ passwordHash: 'h1' });
    expect(isUnlocked(doc(), undefined)).toBe(true);
    expect(isUnlocked(locked, undefined)).toBe(false);
    expect(isUnlocked(locked, unlockValue(locked))).toBe(true);
    expect(isUnlocked(doc({ passwordHash: 'h2' }), unlockValue(locked))).toBe(false);
    expect(isUnlocked(doc({ _id: ID.replace('1111', '9999'), passwordHash: 'h1' }), unlockValue(locked))).toBe(false);
  });
});

describe('changing a sent transfer', () => {
  it('keeps a transfer without a last day open', async () => {
    db.fetch.mockResolvedValue(doc({ status: 'ready' }));
    await updateTransfer(ID, { days: 0 }, sender, NOW);
    const { expiresAt } = db.set.mock.calls[0][1] as { expiresAt: string };
    db.fetch.mockResolvedValue(doc({ status: 'ready', expiresAt }));
    expect(await resolveTransfer(transferToken(ID), new Date('2090-01-01'))).not.toBeNull();
    expect(drive.restoreFolder).not.toHaveBeenCalled();
  });

  it('a new last day reopens an expired transfer, unless Google already deleted it', async () => {
    db.fetch.mockResolvedValue(doc({ status: 'closed' }));
    await updateTransfer(ID, { days: 7 }, sender, NOW);
    expect(db.set).toHaveBeenCalledWith(ID, expect.objectContaining({ status: 'ready', permissionId: 'perm1' }));
    drive.restoreFolder.mockResolvedValueOnce(false);
    await expect(updateTransfer(ID, { days: 7 }, sender, NOW)).rejects.toThrow('kalıcı');
  });

  it('an empty password removes it, and only the sender or a manager may change anything', async () => {
    db.fetch.mockResolvedValue(doc({ status: 'ready', passwordHash: 'h' }));
    await updateTransfer(ID, { password: '' }, sender, NOW);
    expect(db.unset).toHaveBeenCalledWith(['passwordHash']);
    await expect(updateTransfer(ID, { title: 'x' }, other, NOW)).rejects.toThrow('bulunamadı');
  });
});

describe('purgeTransfers', () => {
  it('keeps the record of a folder it could not close, and still cleans the rest', async () => {
    db.fetch.mockResolvedValue([
      { _id: 'a', status: 'ready', folderId: 'fa', permissionId: 'p' },
      { _id: 'b', status: 'uploading', folderId: 'fb' },
      { _id: 'c', status: 'ready', folderId: 'fc', permissionId: 'p' },
      { _id: 'd', status: 'closed', folderId: 'fd' },
    ]);
    drive.closeFolder.mockRejectedValueOnce(new Error('google down'));
    await expect(purgeTransfers(NOW)).rejects.toThrow('google down');
    expect(db.delete.mock.calls).toEqual([['b'], ['d']]);
    // Expired ones are only closed: the sender can still bring them back.
    expect(db.set.mock.calls).toEqual([['c', { status: 'closed', closedAt: NOW.toISOString() }]]);
  });
});

describe('nextByte', () => {
  it('reads the Range header of an interrupted upload', async () => {
    const { nextByte } = await vi.importActual<typeof import('@/lib/transfer/drive')>('@/lib/transfer/drive');
    expect(nextByte('bytes=0-42')).toBe(43);
    expect(nextByte(null)).toBe(0);
    expect(nextByte('garbage')).toBe(0);
  });
});
