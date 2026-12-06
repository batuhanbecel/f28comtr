import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AdminRole } from '@/lib/admin/permissions';

import { makeClient } from './sanityMock';

let sanity = makeClient();
let current: { id: string; name: string; role: AdminRole; mustChangePassword: boolean } | null = null;
const enable = vi.fn();

vi.mock('@/lib/admin/client', () => ({ adminClient: () => sanity.client }));
vi.mock('@/lib/admin/auth', () => ({ isAdminRequest: vi.fn(async () => current) }));
vi.mock('next/headers', () => ({ draftMode: async () => ({ enable, disable: vi.fn(), isEnabled: false }) }));

import { GET } from '@/app/admin/api/preview/route';
import {
  isPreviewDocType,
  PREVIEW_ROUTE,
  previewRouteHref,
  resolvePreviewPath,
  safePreviewPath,
} from '@/lib/admin/preview.shared';
import { ADMIN_COOKIE, createSessionToken, PANEL_PREVIEW_COOKIE, verifyPanelPreviewMarker } from '@/lib/admin/session';

let sessionToken = '';
const req = (qs: string) => {
  const url = new URL(`http://localhost:3000${PREVIEW_ROUTE}${qs}`);
  const cookies = { get: (name: string) => (name === ADMIN_COOKIE && sessionToken ? { name, value: sessionToken } : undefined) };
  return { url: url.toString(), nextUrl: url, headers: new Headers(), cookies } as unknown as Parameters<typeof GET>[0];
};

beforeEach(async () => {
  sanity = makeClient();
  current = { id: 'admin.user.a', name: 'Ayşe', role: 'author', mustChangePassword: false };
  vi.clearAllMocks();
  vi.stubEnv('ADMIN_PASSWORD', 'p'.repeat(20));
  vi.stubEnv('ADMIN_SESSION_SECRET', 's'.repeat(48));
  sessionToken = (await createSessionToken({ sub: 'admin.user.00000000-0000-4000-8000-000000000000', role: 'author', tv: 0 })).token;
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('safePreviewPath (open-redirect guard)', () => {
  it('accepts same-site relative paths', () => {
    expect(safePreviewPath('/ai-powered/works/nike')).toBe('/ai-powered/works/nike');
    expect(safePreviewPath('/about?x=1')).toBe('/about?x=1');
    expect(safePreviewPath('/')).toBe('/');
  });

  it('rejects absolute, protocol-relative and odd URLs', () => {
    for (const bad of [
      'https://evil.example',
      '//evil.example',
      '/\\evil.example',
      '\\\\evil',
      'javascript:alert(1)',
      'about',
      '/a b',
      '/x\n',
      '',
      `/${'a'.repeat(600)}`,
      null,
      42,
    ]) {
      expect(safePreviewPath(bad)).toBeNull();
    }
  });

  it('never targets the panel, API, Studio or _next', () => {
    expect(safePreviewPath('/admin')).toBeNull();
    expect(safePreviewPath('/admin/users')).toBeNull();
    expect(safePreviewPath('/API/draft-mode/enable')).toBeNull();
    expect(safePreviewPath('/studio/desk')).toBeNull();
    expect(safePreviewPath('/_next/static/x.js')).toBeNull();
    expect(safePreviewPath('/administer')).toBe('/administer');
  });

  it('normalizes dot segments before the check', () => {
    expect(safePreviewPath('/about/../admin')).toBeNull();
    expect(safePreviewPath('/a/./b')).toBe('/a/b');
  });
});

describe('previewRouteHref', () => {
  it('goes by id for slug types', () => {
    expect(previewRouteHref({ docRef: { id: 'drafts.aiWork-1', type: 'aiWork' }, previewHref: '/ai-powered/works/old' })).toBe(
      `${PREVIEW_ROUTE}?id=aiWork-1&type=aiWork`,
    );
  });

  it('passes a module previewHref through the guard', () => {
    expect(previewRouteHref({ docRef: { id: 'contactPageCopy', type: 'contactPageCopy' }, previewHref: '/contact' })).toBe(
      `${PREVIEW_ROUTE}?path=%2Fcontact`,
    );
    expect(previewRouteHref({ previewHref: 'https://evil.example' })).toBeNull();
  });

  it('falls back to the type page, or null', () => {
    expect(previewRouteHref({ docRef: { id: 'homeV2PageCopy', type: 'homeV2PageCopy' } })).toBe(
      `${PREVIEW_ROUTE}?id=homeV2PageCopy&type=homeV2PageCopy`,
    );
    expect(previewRouteHref({ docRef: { id: 'seo-1', type: 'seoOverride' } })).toBeNull();
    expect(previewRouteHref({})).toBeNull();
  });

  it('knows which types have a page', () => {
    expect(isPreviewDocType('aiWork')).toBe(true);
    expect(isPreviewDocType('seoOverride')).toBe(false);
    expect(isPreviewDocType('a-b')).toBe(false);
  });
});

describe('resolvePreviewPath', () => {
  it('prefers the draft slug', () => {
    const rows = [
      { _id: 'aiWork-1', _type: 'aiWork', slug: 'old' },
      { _id: 'drafts.aiWork-1', _type: 'aiWork', slug: 'new' },
    ];
    expect(resolvePreviewPath(rows, 'aiWork-1', 'aiWork')).toBe('/ai-powered/works/new');
  });

  it('falls back to the index page without a slug, refuses a type mismatch', () => {
    expect(resolvePreviewPath([{ _id: 'drafts.p', _type: 'photographer', slug: null }], 'p', 'photographer')).toBe('/portfolios');
    expect(resolvePreviewPath([{ _id: 'p', _type: 'aiWork', slug: 'x' }], 'p', 'photographer')).toBeNull();
    expect(resolvePreviewPath([{ _id: 'p', _type: 'aiWork', slug: '../admin' }], 'p', 'aiWork')).toBe('/ai-powered');
  });
});

describe('GET /admin/api/preview', () => {
  it('sends visitors without a session to the login page and keeps draft mode off', async () => {
    current = null;
    const res = await GET(req('?path=/about'));
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe('http://localhost:3000/admin/login');
    expect(enable).not.toHaveBeenCalled();
  });

  it('sends a pending-password user to the profile', async () => {
    current = { ...current!, mustChangePassword: true };
    const res = await GET(req('?path=/about'));
    expect(res.headers.get('location')).toContain('/admin/profile');
    expect(enable).not.toHaveBeenCalled();
  });

  it('enables draft mode and redirects to the draft slug', async () => {
    sanity.client.fetch.mockResolvedValueOnce([
      { _id: 'aiWork-1', _type: 'aiWork', slug: 'nike' },
      { _id: 'drafts.aiWork-1', _type: 'aiWork', slug: 'nike-air' },
    ]);
    const res = await GET(req('?id=aiWork-1&type=aiWork'));
    expect(enable).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe('http://localhost:3000/ai-powered/works/nike-air');
    expect(res.headers.get('cache-control')).toContain('no-store');
  });

  it('ties draft mode to the session with a marker cookie', async () => {
    const res = await GET(req('?path=%2Fcontact'));
    const marker = res.cookies.get(PANEL_PREVIEW_COOKIE);
    expect(marker?.httpOnly).toBe(true);
    expect(marker?.path).toBe('/');
    expect(await verifyPanelPreviewMarker(marker?.value, sessionToken)).toBe(true);
  });

  it('refuses without a session cookie to bind to', async () => {
    sessionToken = '';
    const res = await GET(req('?path=%2Fcontact'));
    expect(res.status).toBe(502);
    expect(enable).not.toHaveBeenCalled();
  });

  it('redirects a guarded relative path', async () => {
    const res = await GET(req('?path=%2Fcontact'));
    expect(res.headers.get('location')).toBe('http://localhost:3000/contact');
    expect(enable).toHaveBeenCalled();
  });

  it('refuses open redirects and bad ids without enabling draft mode', async () => {
    for (const qs of ['?path=https://evil.example', '?path=//evil.example', '?path=/admin', '?id=admin.user.x&type=aiWork', '?id=aiWork-1&type=seoOverride', '']) {
      const res = await GET(req(qs));
      expect(res.status).toBe(400);
    }
    expect(enable).not.toHaveBeenCalled();
    expect(sanity.client.fetch).not.toHaveBeenCalled();
  });

  it('reports a Sanity failure', async () => {
    sanity.client.fetch.mockRejectedValueOnce(new Error('down'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await GET(req('?id=aiWork-1&type=aiWork'));
    expect(res.status).toBe(502);
    expect(enable).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});
