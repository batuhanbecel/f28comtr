import { describe, expect, it } from 'vitest';

import { nextScale, rejectReason, shrunkName } from '@/app/admin/_ui/upload';

describe('shrunkName', () => {
  it('replaces the extension with .jpg and keeps names without one', () => {
    expect(shrunkName('photo')).toBe('photo.jpg');
    expect(shrunkName('a.png')).toBe('a.jpg');
    expect(shrunkName('x.tar.gz')).toBe('x.tar.jpg');
    expect(shrunkName('IMG_0001.HEIC')).toBe('IMG_0001.jpg');
  });

  it('falls back to "image" when nothing is left', () => {
    expect(shrunkName('.hidden')).toBe('image.jpg');
    expect(shrunkName('')).toBe('image.jpg');
  });
});

describe('nextScale', () => {
  it('shrinks by 20% each round', () => {
    expect(nextScale(1)).toBeCloseTo(0.8);
    expect(nextScale(0.8)).toBeCloseTo(0.64);
  });
});

describe('rejectReason', () => {
  it('refuses non-images and SVG, accepts photos', () => {
    expect(rejectReason(new File(['x'], 'a.pdf', { type: 'application/pdf' }))).toContain('yalnızca görsel');
    expect(rejectReason(new File(['x'], 'a.svg', { type: 'image/svg+xml' }))).toContain('yalnızca görsel');
    expect(rejectReason(new File(['x'], 'a.jpg', { type: 'image/jpeg' }))).toBeNull();
  });
});
