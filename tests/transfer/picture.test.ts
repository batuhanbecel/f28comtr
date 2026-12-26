import sharp from 'sharp';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const drive = vi.hoisted(() => ({ thumbnail: vi.fn(), readFile: vi.fn(), savedPreview: vi.fn(), savePreview: vi.fn() }));
vi.mock('@/lib/transfer/drive', () => drive);

import { canMakePicture, filePicture, prepareLargePictures } from '@/lib/transfer/picture';

const MB = 1024 * 1024;
const photo = (over = {}) => ({ name: 'yatay.jpg', size: 73 * MB, mime: 'image/jpeg', driveId: 'd1', ...over });
const jpeg = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: '#c33' } }).jpeg().toBuffer();

beforeEach(() => {
  vi.resetAllMocks();
  drive.thumbnail.mockResolvedValue(null);
  drive.savedPreview.mockResolvedValue(null);
  drive.savePreview.mockResolvedValue(undefined);
});

describe('file pictures', () => {
  it("uses Google's picture when there is one", async () => {
    drive.thumbnail.mockResolvedValue(new Response('x', { headers: { 'content-type': 'image/png' } }));
    expect(await filePicture(photo(), 800)).toMatchObject({ type: 'image/png' });
    expect(drive.savedPreview).not.toHaveBeenCalled();
  });

  it('makes one, keeps it at full size and answers with the asked size', async () => {
    drive.readFile.mockResolvedValue(await jpeg(3000, 1500));
    const made = await filePicture(photo(), 800);
    expect(await sharp(made!.data).metadata()).toMatchObject({ width: 800, height: 400 });
    expect(await sharp(drive.savePreview.mock.calls[0][1]).metadata()).toMatchObject({ width: 2000, height: 1000 });
  });

  it('reads the large file once for requests at the same time, and not at all once kept', async () => {
    drive.readFile.mockResolvedValue(await jpeg(300, 200));
    await Promise.all([filePicture(photo(), 800), filePicture(photo(), 2000), filePicture(photo(), 1200)]);
    expect(drive.readFile).toHaveBeenCalledTimes(1);
    drive.savedPreview.mockResolvedValue(await jpeg(300, 200));
    expect(await filePicture(photo(), 800)).not.toBeNull();
    expect(drive.readFile).toHaveBeenCalledTimes(1);
  });

  it('still answers when keeping it fails, and gives null for a broken file', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    drive.readFile.mockResolvedValueOnce(await jpeg(300, 200)).mockResolvedValueOnce(Buffer.from('broken'));
    drive.savePreview.mockRejectedValue(new Error('full'));
    expect(await filePicture(photo(), 800)).not.toBeNull();
    expect(await filePicture(photo({ driveId: 'd2' }), 800)).toBeNull();
  });

  it('knows what it can read', () => {
    expect(canMakePicture(photo({ mime: 'application/octet-stream', name: 'A.TIF' }))).toBe(true);
    expect(canMakePicture(photo({ mime: 'image/vnd.adobe.photoshop', name: 'a.psd' }))).toBe(false);
    expect(canMakePicture(photo({ size: 301 * MB }))).toBe(false);
  });

  it('prepares only large photos after an upload', async () => {
    drive.savedPreview.mockResolvedValue(await jpeg(300, 200));
    await prepareLargePictures([photo(), photo({ driveId: 'd2', size: 5 * MB }), photo({ driveId: 'd3', name: 'a.mp4', mime: 'video/mp4' })]);
    expect(drive.savedPreview.mock.calls).toEqual([['d1']]);
  });
});
