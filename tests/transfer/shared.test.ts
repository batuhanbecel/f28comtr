import { afterEach, describe, expect, it, vi } from 'vitest';

import { mergeFiles, type PickedFile } from '@/lib/transfer/dropped';
import {
  cleanFileName,
  formatBytes,
  parseRecipients,
  sanitizeTransferInput,
  TRANSFER_MAX_FILES,
  transferLink,
  transferRoute,
} from '@/lib/transfer/shared';

const TOKEN = 'A'.repeat(43);
const HOST = 'transfer.f28.com.tr';
const file = { name: 'a.jpg', size: 10, mime: 'image/jpeg' };

afterEach(() => vi.unstubAllEnvs());

describe('transferRoute', () => {
  it('maps the subdomain to the transfer pages', () => {
    expect(transferRoute(HOST, '/')).toEqual({ kind: 'page', path: '/transfer' });
    expect(transferRoute(HOST, `/${TOKEN}`)).toEqual({ kind: 'page', path: `/transfer/${TOKEN}` });
    expect(transferRoute(HOST, `/transfer/${TOKEN}`)).toEqual({ kind: 'page', path: `/transfer/${TOKEN}` });
  });
  it('maps short links, never the ten-letter pages of the site', () => {
    expect(transferRoute(HOST, '/aB3dEfGhIj')).toEqual({ kind: 'page', path: '/transfer/aB3dEfGhIj' });
    expect(transferRoute(HOST, '/production')).toEqual({ kind: 'away' });
  });
  it('sends other subdomain pages to the main site but keeps the API', () => {
    expect(transferRoute(HOST, '/about')).toEqual({ kind: 'away' });
    expect(transferRoute(HOST, '/portfolios')).toEqual({ kind: 'away' });
    expect(transferRoute(HOST, `/api/transfer/${TOKEN}/f0`)).toEqual({ kind: 'none' });
  });
  it('leaves the main site alone', () => {
    expect(transferRoute('f28.com.tr', '/')).toEqual({ kind: 'none' });
    expect(transferRoute('f28.com.tr', `/${TOKEN}`)).toEqual({ kind: 'none' });
    expect(transferRoute('f28.com.tr', '/transfer')).toEqual({ kind: 'page', path: '/transfer' });
    expect(transferRoute(null, '/')).toEqual({ kind: 'none' });
  });
});

describe('transferLink', () => {
  it('uses the subdomain, except on a local server', () => {
    expect(transferLink(TOKEN, 'https://f28.com.tr')).toBe(`https://${HOST}/${TOKEN}`);
    expect(transferLink(TOKEN, 'http://localhost:3000')).toBe(`http://localhost:3000/transfer/${TOKEN}`);
    expect(transferLink(TOKEN, 'https://localhost.evil.com')).toBe(`https://${HOST}/${TOKEN}`);
  });
});

describe('sanitizeTransferInput', () => {
  const ok = { title: ' Kampanya ', message: 'a\nb', days: 14, password: '', recipients: ['A@b.co', 'a@b.co'], files: [file] };

  it('cleans valid input', () => {
    expect(sanitizeTransferInput(ok)).toEqual({
      title: 'Kampanya',
      message: 'a\nb',
      days: 14,
      password: '',
      recipients: ['a@b.co'],
      files: [file],
    });
  });
  it('falls back to the first file name and the default lifetime', () => {
    expect(sanitizeTransferInput({ files: [file], days: 999 })).toMatchObject({ title: 'a.jpg', days: 7 });
  });
  it.each([
    [{ ...ok, files: [] }, /En az bir dosya/],
    [{ ...ok, files: Array(TRANSFER_MAX_FILES + 1).fill(file) }, /en fazla/],
    [{ ...ok, files: [{ ...file, size: 0 }] }, /boş/],
    [{ ...ok, files: [{ ...file, size: 201 * 1024 ** 3 }] }, /200 GB/],
    [{ ...ok, password: '123' }, /Şifre/],
    [{ ...ok, recipients: ['nope'] }, /Geçersiz e-posta/],
    [{ ...ok, recipients: ['a@b.co\r\nBcc: x@y.zz<'] }, /Geçersiz e-posta/],
    [{ ...ok, recipients: Array.from({ length: 11 }, (_, i) => `a${i}@b.co`) }, /alıcı/],
    [null, /Geçersiz form/],
  ])('rejects %#', (raw, message) => {
    expect(sanitizeTransferInput(raw)).toMatch(message);
  });
  it('drops an unusable mime type', () => {
    expect(sanitizeTransferInput({ ...ok, files: [{ ...file, mime: 'x\r\ny' }] })).toMatchObject({ files: [{ mime: 'application/octet-stream' }] });
  });
});

describe('names, addresses and sizes', () => {
  it('removes bidi overrides and keeps the extension of a long name', () => {
    expect(cleanFileName('foto\u202egpj.exe')).toBe('fotogpj.exe');
    const long = cleanFileName(`${'x'.repeat(500)}.tiff`);
    expect(long).toHaveLength(240);
    expect(long.endsWith('.tiff')).toBe(true);
  });
  it('splits recipients on commas, semicolons and spaces', () => {
    expect(parseRecipients(' a@b.co, c@d.co;e@f.co  a@b.co ')).toEqual(['a@b.co', 'c@d.co', 'e@f.co']);
  });
  it('formats sizes per language', () => {
    expect(formatBytes(1.5 * 1024 ** 3)).toBe('1,5 GB');
    expect(formatBytes(1.5 * 1024 ** 3, 'en')).toBe('1.5 GB');
    expect(formatBytes(512)).toBe('512 B');
  });
});

it('mergeFiles skips a file that is already listed', () => {
  const pick = (name: string): PickedFile => ({ name, file: new File(['x'], name, { lastModified: 1 }) });
  expect(mergeFiles([pick('a')], [pick('a'), pick('b'), pick('b')]).map((f) => f.name)).toEqual(['a', 'b']);
});
