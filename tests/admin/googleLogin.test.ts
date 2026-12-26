import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { makeClient } from './sanityMock';

let sanity = makeClient();
const cookieJar = new Map<string, string>();
const logActivity = vi.fn();

vi.mock('@/lib/admin/client', () => ({ adminClient: () => sanity.client }));
vi.mock('@/lib/admin/activity', () => ({ logActivity: (...a: unknown[]) => logActivity(...a) }));
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (n: string) => (cookieJar.has(n) ? { value: cookieJar.get(n)! } : undefined),
    set: (n: string, v: string) => void cookieJar.set(n, v),
    delete: (o: { name: string }) => void cookieJar.delete(o.name),
  }),
  headers: async () => new Headers(),
}));

import { GET as start } from '@/app/admin/api/google/route';
import { GET as callback } from '@/app/admin/api/google/callback/route';
import { decodeGoogleFlow, GOOGLE_FLOW_COOKIE, googleUserId, loginOrigin, readIdToken } from '@/lib/admin/googleLogin';
import { ADMIN_COOKIE, PENDING_2FA_COOKIE, verifySessionToken } from '@/lib/admin/session';

const HOST = 'transfer.f28.com.tr';
const CLIENT = 'client-id';
const USER_ID = 'admin.user.0f8fad5b-d9cb-469f-a165-70867728950e';
const claims = (over: Record<string, unknown> = {}) => ({
  iss: 'https://accounts.google.com',
  aud: CLIENT,
  exp: Math.floor(Date.now() / 1000) + 3600,
  hd: 'f28.com.tr',
  email: 'Ada@f28.com.tr',
  email_verified: true,
  name: 'Ada',
  ...over,
});
const jwt = (c: object) => `h.${Buffer.from(JSON.stringify(c)).toString('base64url')}.s`;
const req = (path: string, cookie?: string, host = HOST) =>
  new NextRequest(`https://${host}${path}`, { headers: { host, ...(cookie ? { cookie: `${GOOGLE_FLOW_COOKIE}=${cookie}` } : {}) } });

/** Whole round trip: start, Google's answer with `over` in the claims, callback. */
async function signIn(over: Record<string, unknown> = {}, next = '/transfer', state?: string) {
  const started = await start(req(`/admin/api/google?next=${encodeURIComponent(next)}`));
  const cookie = started.cookies.get(GOOGLE_FLOW_COOKIE)!.value;
  const flow = decodeGoogleFlow(cookie)!;
  const google = vi.fn(async () => Response.json({ id_token: jwt(claims({ nonce: flow.nonce, ...over })) }));
  vi.stubGlobal('fetch', google);
  const res = await callback(req(`/admin/api/google/callback?code=abc&state=${state ?? flow.state}`, cookie));
  return { res, google, flow, location: res.headers.get('location') };
}

beforeEach(() => {
  sanity = makeClient();
  sanity.client.fetch.mockResolvedValue(null);
  sanity.client.createIfNotExists.mockImplementation((async (d: object) => d) as never);
  cookieJar.clear();
  logActivity.mockClear();
  vi.stubEnv('ADMIN_PASSWORD', 'owner-password-1234567890');
  vi.stubEnv('ADMIN_SESSION_SECRET', 's'.repeat(40));
  vi.stubEnv('GOOGLE_LOGIN_CLIENT_ID', CLIENT);
  vi.stubEnv('GOOGLE_LOGIN_CLIENT_SECRET', 'secret');
  vi.stubEnv('GOOGLE_LOGIN_DOMAIN', '');
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://www.f28.com.tr');
  vi.stubEnv('NEXT_PUBLIC_TRANSFER_URL', '');
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('start', () => {
  it('goes to Google with PKCE and comes back to the same host', async () => {
    const res = await start(req('/admin/api/google?next=/transfer'));
    const url = new URL(res.headers.get('location')!);
    expect(url.origin).toBe('https://accounts.google.com');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      redirect_uri: `https://${HOST}/admin/api/google/callback`,
      code_challenge_method: 'S256',
      hd: 'f28.com.tr',
    });
    const flow = decodeGoogleFlow(res.cookies.get(GOOGLE_FLOW_COOKIE)!.value)!;
    expect(flow.next).toBe('/transfer');
    expect(url.toString()).not.toContain(flow.verifier);
  });
  it('drops a foreign next', async () => {
    const res = await start(req('/admin/api/google?next=https://evil.example'));
    expect(decodeGoogleFlow(res.cookies.get(GOOGLE_FLOW_COOKIE)!.value)!.next).toBe('/admin');
  });
  it('continues on the main site from an unknown host, and falls back without keys', async () => {
    const other = await start(req('/admin/api/google?next=/transfer', undefined, 'evil.example'));
    expect(other.headers.get('location')).toBe('https://www.f28.com.tr/admin/api/google?next=%2Ftransfer');
    vi.stubEnv('GOOGLE_LOGIN_CLIENT_ID', '');
    const off = await start(req('/admin/api/google?next=/transfer'));
    expect(off.headers.get('location')).toContain('/admin/login?google=hata');
  });
  it('knows its own hosts only', () => {
    expect(loginOrigin('www.f28.com.tr')).toBe('https://www.f28.com.tr');
    expect(loginOrigin('localhost:3000')).toBe('http://localhost:3000');
    expect(loginOrigin('transfer.f28.com.tr.evil.example')).toBeNull();
    expect(loginOrigin(null)).toBeNull();
  });
});

describe('callback', () => {
  it('turns an unknown company account into a sender without a password', async () => {
    const { res } = await signIn();
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('content="0;url=/transfer"');
    const [doc] = sanity.client.createIfNotExists.mock.calls[0] as unknown as [Record<string, unknown>];
    expect(doc).toMatchObject({ _id: googleUserId('ada@f28.com.tr'), email: 'ada@f28.com.tr', role: 'sender', disabled: false });
    expect(doc).not.toHaveProperty('passwordHash');
    expect(await verifySessionToken(cookieJar.get(ADMIN_COOKIE))).toMatchObject({ sub: doc._id, role: 'sender', tv: doc.tokenVersion });
  });
  it('keeps the role of a known user', async () => {
    sanity.client.fetch.mockResolvedValue({ _id: USER_ID, email: 'ada@f28.com.tr', role: 'editor', tokenVersion: 4 });
    await signIn();
    expect(sanity.client.createIfNotExists).not.toHaveBeenCalled();
    expect(await verifySessionToken(cookieJar.get(ADMIN_COOKIE))).toMatchObject({ sub: USER_ID, role: 'editor', tv: 4 });
  });
  it('refuses a disabled user', async () => {
    sanity.client.fetch.mockResolvedValue({ _id: USER_ID, email: 'ada@f28.com.tr', role: 'editor', disabled: true });
    expect((await signIn()).location).toContain('google=kapali');
    expect(cookieJar.size).toBe(0);
  });
  it('still asks for the second factor', async () => {
    sanity.client.fetch.mockResolvedValue({ _id: USER_ID, email: 'ada@f28.com.tr', role: 'admin', tokenVersion: 1, totp: true });
    const { res } = await signIn();
    expect(await res.text()).toContain('url=/admin/login"');
    expect(cookieJar.has(ADMIN_COOKIE)).toBe(false);
    expect(cookieJar.has(PENDING_2FA_COOKIE)).toBe(true);
  });
  it('does not take over an id whose user now has another address', async () => {
    sanity.client.createIfNotExists.mockImplementationOnce((async (d: object) => ({ ...d, email: 'x@f28.com.tr', role: 'admin' })) as never);
    await signIn();
    const session = await verifySessionToken(cookieJar.get(ADMIN_COOKIE));
    expect(session?.role).toBe('sender');
    expect(session?.sub).not.toBe(googleUserId('ada@f28.com.tr'));
  });
  it.each([
    ['personal Gmail', { hd: undefined, email: 'ada@gmail.com' }, 'alan'],
    ['company-looking address without hd', { hd: undefined }, 'alan'],
    ['another company', { hd: 'other.com' }, 'alan'],
    ['unverified address', { email_verified: false }, 'hata'],
    ['other app', { aud: 'someone-else' }, 'hata'],
    ['other issuer', { iss: 'https://evil.example' }, 'hata'],
    ['replayed nonce', { nonce: 'x' }, 'hata'],
    ['expired', { exp: 1 }, 'hata'],
  ])('refuses: %s', async (_name, over, error) => {
    const { location } = await signIn(over);
    expect(location).toContain(`https://${HOST}/admin/login?google=${error}`);
    expect(cookieJar.size).toBe(0);
    expect(sanity.client.createIfNotExists).not.toHaveBeenCalled();
  });
  it('never asks Google with a wrong state or without the flow cookie', async () => {
    const { location, google } = await signIn({}, '/transfer', 'A'.repeat(43));
    expect(location).toContain('google=sure');
    expect(google).not.toHaveBeenCalled();
    const bare = await callback(req(`/admin/api/google/callback?code=abc&state=${'A'.repeat(43)}`));
    expect(bare.headers.get('location')).toContain('google=sure');
  });
  it('fails closed when Sanity is down', async () => {
    sanity.client.fetch.mockRejectedValue(new Error('down'));
    expect((await signIn()).location).toContain('google=hata');
    expect(cookieJar.size).toBe(0);
  });
  it('reads junk tokens as nothing', () => {
    for (const t of [undefined, '', 'a.b', `h.${Buffer.from('null').toString('base64url')}.s`]) {
      expect(readIdToken(t, { clientId: CLIENT, domain: 'f28.com.tr', nonce: 'n' })).toBeNull();
    }
  });
});
