import { describe, expect, it } from 'vitest';

import { fileKind } from '@/app/transfer/FileGlyph';

describe('fileKind', () => {
  it.each([
    ['castpaket - Kopya.zip', 'archive'],
    ['KV.PSD', 'layers'],
    ['kapak.jpg', 'image'],
    ['kare.CR3', 'raw'],
    ['logo.ai', 'vector'],
    ['katalog.indd', 'layout'],
    ['film.mov', 'video'],
    ['teklif.pdf', 'text'],
    ['uzantısız', 'other'],
  ])('%s → %s', (name, kind) => expect(fileKind(name)).toBe(kind));

  it('goes by the extension before the type, and by the type without one', () => {
    expect(fileKind('KV.psd', 'image/vnd.adobe.photoshop')).toBe('layers');
    expect(fileKind('film', 'video/mp4')).toBe('video');
  });
});
