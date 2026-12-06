import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/redirects', () => ({ findRedirect: vi.fn(async () => null) }));

import {
  ADMIN_COOKIE,
  createPanelPreviewMarker,
  createSessionToken,
  DRAFT_MODE_COOKIE,
  PANEL_PREVIEW_COOKIE,
} from '@/lib/admin/session';
import { proxy } from '@/proxy';

const USER_ID = 'admin.user.0f8fad5b-d9cb-469f-a165-70867728950e';

function request(cookies: Record<string, string>, path = '/about') {
  const cookie = Object.entries(cookies)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
  return new NextRequest(`http://localhost:3000${path}`, { headers: { cookie } });
}

/** Cookie header the page render receives (only set when the proxy rewrote the request headers). */
function forwardedCookie(res: Response): string | null {
  return res.headers.get('x-middleware-request-cookie');
}

let session = '';
let marker = '';

beforeEach(async () => {
  vi.stubEnv('ADMIN_PASSWORD', 'owner-password-1234');
  vi.stubEnv('ADMIN_SESSION_SECRET', 's'.repeat(40));
  session = (await createSessionToken({ sub: USER_ID, role: 'author', tv: 0 })).token;
  marker = (await createPanelPreviewMarker(session))!;
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('proxy: panel preview draft mode follows the session', () => {
  it('keeps draft mode while the marker matches the session', async () => {
    const res = await proxy(request({ [DRAFT_MODE_COOKIE]: 'x', [PANEL_PREVIEW_COOKIE]: marker, [ADMIN_COOKIE]: session }));
    expect(res.cookies.get(DRAFT_MODE_COOKIE)).toBeUndefined();
    expect(forwardedCookie(res)).toBeNull();
  });

  it('drops draft mode after logout (no session cookie), for this request and the browser', async () => {
    const res = await proxy(request({ [DRAFT_MODE_COOKIE]: 'x', [PANEL_PREVIEW_COOKIE]: marker, f28_lang: 'tr' }));
    const bypass = res.cookies.get(DRAFT_MODE_COOKIE);
    expect(bypass?.value).toBe('');
    expect(bypass?.path).toBe('/');
    expect(bypass?.expires?.valueOf()).toBe(0);
    expect(res.cookies.get(PANEL_PREVIEW_COOKIE)?.value).toBe('');
    const forwarded = forwardedCookie(res) ?? '';
    expect(forwarded).not.toContain(DRAFT_MODE_COOKIE);
    expect(forwarded).not.toContain(PANEL_PREVIEW_COOKIE);
    expect(forwarded).toContain('f28_lang=tr');
  });

  it('drops it after another login (marker from an older session)', async () => {
    const newer = (await createSessionToken({ sub: USER_ID, role: 'author', tv: 0 }, Date.now() + 2000)).token;
    const res = await proxy(request({ [DRAFT_MODE_COOKIE]: 'x', [PANEL_PREVIEW_COOKIE]: marker, [ADMIN_COOKIE]: newer }));
    expect(res.cookies.get(DRAFT_MODE_COOKIE)?.value).toBe('');
  });

  it('leaves draft mode without a marker alone (Sanity Presentation)', async () => {
    const res = await proxy(request({ [DRAFT_MODE_COOKIE]: 'x' }));
    expect(res.cookies.get(DRAFT_MODE_COOKIE)).toBeUndefined();
    expect(forwardedCookie(res)).toBeNull();
  });
});
