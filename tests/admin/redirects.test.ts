import { beforeEach, describe, expect, it, vi } from 'vitest';

import { makeClient } from './sanityMock';

let sanity = makeClient();
const logActivity = vi.fn();
const trashDocument = vi.fn<(...args: unknown[]) => Promise<{ trashId: string }>>(async () => ({ trashId: 'admin.trash.x' }));

vi.mock('@/lib/admin/client', () => ({ adminClient: () => sanity.client }));
vi.mock('@/lib/admin/activity', () => ({
  logActivity: (...args: unknown[]) => logActivity(...args),
  SYSTEM_ACTOR: { id: 'system', name: 'Zamanlayıcı' },
}));
vi.mock('@/lib/admin/trashCore', () => ({ trashDocument: (...args: unknown[]) => trashDocument(...args) }));
vi.mock('@/lib/admin/snapshots', () => ({ recordSnapshot: vi.fn(async () => {}) }));
vi.mock('next/server', () => ({ after: (fn: () => unknown) => void fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

import { saveRedirect, setRedirectsEnabled, trashRedirects } from '@/lib/admin/redirects';
import {
  findRedirect,
  getRedirectMap,
  REDIRECT_QUERY,
  REDIRECT_RETRY_MS,
  REDIRECT_TTL_MS,
  redirectQueryUrl,
  resetRedirectCache,
  type RuleFetcher,
} from '@/lib/redirects';
import {
  buildRedirectMap,
  checkRedirect,
  findRedirectProblems,
  isRedirectablePath,
  normalizeRedirectFrom,
  redirectFromError,
  redirectToError,
  requestPathKey,
  resolveRedirect,
  sanitizeRedirectInput,
  siteHostsFor,
  targetKey,
  type RedirectRule,
} from '@/lib/redirects.shared';

const actor = { id: 'admin.user.11111111-2222-4333-8444-555555555555', name: 'Ayşe' };
const ORIGIN = 'https://www.f28.com.tr';
const HOSTS = siteHostsFor(ORIGIN);

const rule = (id: string, from: string, to: string, extra: Partial<RedirectRule> = {}): RedirectRule => ({
  id,
  from,
  to,
  permanent: true,
  enabled: true,
  ...extra,
});

beforeEach(() => {
  sanity = makeClient();
  vi.clearAllMocks();
  resetRedirectCache();
});

describe('redirectFromError / normalizeRedirectFrom', () => {
  it('accepts and normalizes page paths', () => {
    expect(normalizeRedirectFrom('/eski-sayfa')).toBe('/eski-sayfa');
    expect(normalizeRedirectFrom('  /eski//sayfa/  ')).toBe('/eski/sayfa');
    expect(normalizeRedirectFrom('/hakk%C4%B1m%C4%B1zda')).toBe('/hakkımızda');
    expect(normalizeRedirectFrom('/Ekip')).toBe('/Ekip');
  });

  it.each([
    ['', 'gerekli'],
    ['eski', '/ ile başlamalı'],
    ['//evil.com', 'site yolu'],
    ['/a?b=1', '? veya #'],
    ['/a#x', '? veya #'],
    ['/', 'Ana sayfa'],
    ['/a b', 'boşluk'],
    ['/a\\b', 'geçersiz karakter'],
    ['/%E0%A4%A', '% kodlaması'],
    ['/a/../admin', '. veya ..'],
    ['/admin', '/admin'],
    ['/admin/users', '/admin'],
    ['/Studio/desk', '/admin'],
    ['/api/revalidate', '/admin'],
    ['/_next/static/x', '/admin'],
    ['/robots.txt', 'uzantılı'],
    ['/img/logo.PNG', 'uzantılı'],
    ['/100%25', '%, ? veya #'],
    ['/a%3Fb', '%, ? veya #'],
    ['/a%23b', '%, ? veya #'],
  ])('rejects %j', (value, fragment) => {
    expect(redirectFromError(value)).toContain(fragment);
    expect(normalizeRedirectFrom(value)).toBeNull();
  });

  it('stores a form that validates and normalizes to itself again', () => {
    for (const raw of ['/hakk%C4%B1m%C4%B1zda', '/a%2Fb', '  /Eski//Sayfa/ ']) {
      const stored = normalizeRedirectFrom(raw) as string;
      expect(stored).not.toBeNull();
      expect(normalizeRedirectFrom(stored)).toBe(stored);
    }
  });

  it('does not treat /administrator or /apis as reserved', () => {
    expect(redirectFromError('/administrator')).toBeNull();
    expect(redirectFromError('/apis')).toBeNull();
  });
});

describe('redirectToError / targetKey', () => {
  it('accepts site paths (with query/hash) and http(s) URLs', () => {
    expect(redirectToError('/yeni')).toBeNull();
    expect(redirectToError('/yeni?x=1#y')).toBeNull();
    expect(redirectToError('https://example.com/a')).toBeNull();
    expect(redirectToError('http://example.com')).toBeNull();
  });

  it.each([
    ['', 'gerekli'],
    ['javascript:alert(1)', 'http:// veya https://'],
    ['ftp://x.com', 'http:// veya https://'],
    ['//evil.com', 'site yolu'],
    ['yeni-sayfa', 'site yolu'],
    ['https://u:p@x.com', 'kullanıcı adı'],
    ['/a b', 'boşluk'],
    ['/x/../eski', '. veya ..'],
    ['/x/%2E%2E/eski?y=1', '. veya ..'],
    ['/./eski', '. veya ..'],
    ['/a%5C', 'geçersiz karakter'],
    ['/a%20b', 'boşluk'],
    ['/x%0Ay', 'geçersiz karakter'],
  ])('rejects %j', (value, fragment) => {
    expect(redirectToError(value)).toContain(fragment);
  });

  it('cannot hide a loop behind dot segments in the target', () => {
    const others = [rule('b', '/b', '/a')];
    expect(checkRedirect({ id: null, from: '/a', to: '/x/../b', enabled: true }, others, HOSTS).to).toContain('. veya ..');
  });

  it('maps own-site URLs to path keys and external URLs to null', () => {
    expect(targetKey('/Yeni/?x=1', HOSTS)).toBe('/yeni');
    expect(targetKey('https://f28.com.tr/Yeni', HOSTS)).toBe('/yeni');
    expect(targetKey('https://www.f28.com.tr/yeni', HOSTS)).toBe('/yeni');
    expect(targetKey('https://example.com/yeni', HOSTS)).toBeNull();
  });

  it('cannot hide a loop behind a trailing backslash the proxy strips', () => {
    expect(targetKey('https://f28.com.tr/a%5C', HOSTS)).toBe('/a');
    expect(checkRedirect({ id: null, from: '/a', to: 'https://f28.com.tr/a%5C', enabled: true }, [], HOSTS).to).toBeTruthy();
  });
});

describe('isRedirectablePath / requestPathKey', () => {
  it('only lets page paths through', () => {
    expect(isRedirectablePath('/eski')).toBe(true);
    expect(isRedirectablePath('/')).toBe(false);
    expect(isRedirectablePath('/admin/login')).toBe(false);
    expect(isRedirectablePath('/studio')).toBe(false);
    expect(isRedirectablePath('/api/x')).toBe(false);
    expect(isRedirectablePath('/_next/data/x.json')).toBe(false);
    expect(isRedirectablePath('/sitemap.xml')).toBe(false);
  });

  it('decodes and lowercases request paths', () => {
    expect(requestPathKey('/Hakk%C4%B1m%C4%B1zda/')).toBe('/hakkımızda');
    expect(requestPathKey('/%E0%A4%A')).toBeNull();
  });
});

describe('sanitizeRedirectInput', () => {
  it('whitelists, trims and defaults booleans to true', () => {
    expect(sanitizeRedirectInput({ from: ' /a ', to: ' /b ', note: ' n ', extra: 1 })).toEqual({
      from: '/a',
      to: '/b',
      permanent: true,
      enabled: true,
      note: 'n',
    });
    expect(sanitizeRedirectInput({ from: '/a', to: '/b', permanent: false, enabled: false })).toMatchObject({
      permanent: false,
      enabled: false,
    });
  });

  it('rejects non-objects and long notes', () => {
    expect(sanitizeRedirectInput(null)).toBe('Geçersiz form.');
    expect(sanitizeRedirectInput({ from: '/a', to: '/b', note: 'x'.repeat(201) })).toContain('Not en fazla');
  });
});

describe('checkRedirect', () => {
  const others = [rule('r1', '/a', '/b'), rule('r2', '/c', 'https://example.com'), rule('r3', '/off', '/x', { enabled: false })];

  it('passes a fresh, unrelated rule', () => {
    expect(checkRedirect({ id: null, from: '/new', to: '/target', enabled: true }, others, HOSTS)).toEqual({});
  });

  it('rejects a duplicate source (case-insensitive, disabled rules too)', () => {
    expect(checkRedirect({ id: null, from: '/A/', to: '/z', enabled: true }, others, HOSTS).from).toContain('zaten');
    expect(checkRedirect({ id: null, from: '/off', to: '/z', enabled: true }, others, HOSTS).from).toContain('zaten');
  });

  it('allows editing a rule without tripping over itself', () => {
    expect(checkRedirect({ id: 'r1', from: '/a', to: '/b2', enabled: true }, others, HOSTS)).toEqual({});
  });

  it('rejects self-redirects, also via the own domain', () => {
    expect(checkRedirect({ id: null, from: '/s', to: '/S?x=1', enabled: true }, others, HOSTS).to).toContain('aynı');
    expect(checkRedirect({ id: null, from: '/s', to: 'https://f28.com.tr/s', enabled: true }, others, HOSTS).to).toContain('aynı');
  });

  it('rejects loops and chains among enabled rules', () => {
    expect(checkRedirect({ id: null, from: '/b', to: '/a', enabled: true }, others, HOSTS).to).toContain('Döngü');
    expect(checkRedirect({ id: null, from: '/z', to: '/a', enabled: true }, others, HOSTS).to).toContain('Zincir');
    expect(checkRedirect({ id: null, from: '/b', to: '/q', enabled: true }, others, HOSTS).from).toContain('zincir');
  });

  it('ignores disabled rules for chains and skips the check for a disabled candidate', () => {
    expect(checkRedirect({ id: null, from: '/y', to: '/off', enabled: true }, others, HOSTS)).toEqual({});
    expect(checkRedirect({ id: null, from: '/b', to: '/a', enabled: false }, others, HOSTS)).toEqual({});
  });
});

describe('findRedirectProblems / buildRedirectMap', () => {
  it('flags loops, chains, duplicates, self and invalid rules', () => {
    const rules = [
      rule('l1', '/l1', '/l2'),
      rule('l2', '/l2', '/l1'),
      rule('c1', '/c1', '/c2'),
      rule('c2', '/c2', '/final'),
      rule('d1', '/dup', '/x'),
      rule('d2', '/DUP', '/y'),
      rule('s1', '/self', 'https://www.f28.com.tr/self'),
      rule('bad', '/admin/x', '/y'),
      rule('off', '/off', '/off', { enabled: false }),
    ];
    const problems = findRedirectProblems(rules, HOSTS);
    expect(Object.fromEntries(problems)).toEqual({
      l1: 'loop',
      l2: 'loop',
      c1: 'chain',
      d2: 'duplicate',
      s1: 'self',
      bad: 'invalid',
    });
    const map = buildRedirectMap(rules, HOSTS);
    expect([...map.keys()].sort()).toEqual(['/c1', '/c2', '/dup']);
    expect(map.get('/dup')?.id).toBe('d1');
  });
});

describe('resolveRedirect', () => {
  const map = buildRedirectMap(
    [
      rule('p', '/eski', '/yeni'),
      rule('t', '/kampanya', '/yeni?utm=1#form', { permanent: false }),
      rule('x', '/dis', 'https://example.com/a?b=1'),
      rule('tr', '/hakkımızda', '/about'),
    ],
    HOSTS,
  );

  it('redirects exact matches with 308/307 and keeps the query string', () => {
    expect(resolveRedirect(map, '/eski', '', ORIGIN)).toEqual({ location: `${ORIGIN}/yeni`, status: 308 });
    expect(resolveRedirect(map, '/Eski/', '?ref=x&lang=en', ORIGIN)).toEqual({
      location: `${ORIGIN}/yeni?ref=x&lang=en`,
      status: 308,
    });
    expect(resolveRedirect(map, '/kampanya', '?utm=2&a=1', ORIGIN)).toEqual({
      location: `${ORIGIN}/yeni?utm=1&a=1#form`,
      status: 307,
    });
    expect(resolveRedirect(map, '/dis', '?c=2', ORIGIN)?.location).toBe('https://example.com/a?b=1&c=2');
    expect(resolveRedirect(map, '/hakk%C4%B1m%C4%B1zda', '', ORIGIN)?.location).toBe(`${ORIGIN}/about`);
  });

  it('never matches prefixes, reserved paths or files', () => {
    expect(resolveRedirect(map, '/eski/alt', '', ORIGIN)).toBeNull();
    expect(resolveRedirect(map, '/eskisi', '', ORIGIN)).toBeNull();
    expect(resolveRedirect(map, '/admin', '', ORIGIN)).toBeNull();
    expect(resolveRedirect(map, '/eski.png', '', ORIGIN)).toBeNull();
  });
});

describe('redirect loader (proxy cache)', () => {
  const rules = [rule('p', '/eski', '/yeni')];

  it('builds the CDN URL only with a valid project and dataset', () => {
    const url = redirectQueryUrl({ NEXT_PUBLIC_SANITY_PROJECT_ID: 'abc123', NEXT_PUBLIC_SANITY_DATASET: 'production' });
    expect(url).toMatch(/^https:\/\/abc123\.apicdn\.sanity\.io\/v2025-01-01\/data\/query\/production\?/);
    expect(new URL(url as string).searchParams.get('perspective')).toBe('published');
    expect(new URL(url as string).searchParams.get('query')).toBe(REDIRECT_QUERY);
    expect(redirectQueryUrl({})).toBeNull();
    expect(redirectQueryUrl({ NEXT_PUBLIC_SANITY_PROJECT_ID: 'a/b', NEXT_PUBLIC_SANITY_DATASET: 'x' })).toBeNull();
  });

  it('caches for the TTL and shares one in-flight fetch', async () => {
    let t = 1_000;
    const fetcher = vi.fn<RuleFetcher>(async () => rules);
    const opts = { fetcher, now: () => t };
    const [a, b] = await Promise.all([getRedirectMap(opts), getRedirectMap(opts)]);
    expect(a).toBe(b);
    expect(fetcher).toHaveBeenCalledTimes(1);
    t += REDIRECT_TTL_MS - 1;
    await getRedirectMap(opts);
    expect(fetcher).toHaveBeenCalledTimes(1);
    // Expired: the stale table answers at once while a refresh runs.
    t += 2;
    const stale = await getRedirectMap(opts);
    expect(stale.size).toBe(1);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('hands the background refresh to waitUntil so it outlives the response', async () => {
    let t = 0;
    const fetcher = vi.fn<RuleFetcher>(async () => rules);
    await getRedirectMap({ fetcher, now: () => t });
    t += REDIRECT_TTL_MS + 1;
    const waitUntil = vi.fn();
    const stale = await getRedirectMap({ fetcher, now: () => t, waitUntil });
    expect(stale.size).toBe(1);
    expect(waitUntil).toHaveBeenCalledTimes(1);
    await expect(waitUntil.mock.calls[0][0]).resolves.toBeInstanceOf(Map);
    // A fresh table never schedules background work.
    const fresh = vi.fn();
    await getRedirectMap({ fetcher, now: () => t, waitUntil: fresh });
    expect(fresh).not.toHaveBeenCalled();
  });

  it('fails open with no table, keeps the last good table on errors and retries later', async () => {
    let t = 0;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const failing = vi.fn<RuleFetcher>(async () => {
      throw new Error('down');
    });
    expect(await findRedirect('/eski', '', ORIGIN, { fetcher: failing, now: () => t })).toBeNull();

    resetRedirectCache();
    const good = vi.fn<RuleFetcher>(async () => rules);
    await getRedirectMap({ fetcher: good, now: () => t });
    t += REDIRECT_TTL_MS + 1;
    await getRedirectMap({ fetcher: failing, now: () => t }); // background refresh fails
    await Promise.resolve();
    const hit = await findRedirect('/eski', '', ORIGIN, { fetcher: failing, now: () => t });
    expect(hit?.location).toBe(`${ORIGIN}/yeni`);
    const calls = failing.mock.calls.length;
    t += REDIRECT_RETRY_MS - 1;
    await getRedirectMap({ fetcher: failing, now: () => t });
    expect(failing.mock.calls.length).toBe(calls);
    warn.mockRestore();
  });

  it('gives up after the timeout and serves normally', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const hanging: RuleFetcher = (signal) =>
      new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))));
    const hit = await findRedirect('/eski', '', ORIGIN, { fetcher: hanging, timeoutMs: 10 });
    expect(hit).toBeNull();
    warn.mockRestore();
  });
});

describe('saveRedirect', () => {
  it('creates a published doc with the normalized source and logs it', async () => {
    sanity.client.fetch.mockResolvedValueOnce([{ _id: 'r1', _rev: 'v1', from: '/a', to: '/b' }]);
    const res = await saveRedirect(actor, null, { from: '/Yeni-Kaynak/', to: '/hedef', permanent: false, note: '' });
    expect(res).toMatchObject({ ok: true, created: true });
    const ops = sanity.transactions[0].ops;
    expect(ops).toHaveLength(1);
    expect(ops[0][0]).toBe('create');
    expect(ops[0][1]).toMatchObject({ _type: 'redirect', from: '/Yeni-Kaynak', to: '/hedef', permanent: false, enabled: true });
    expect(ops[0][1]).not.toHaveProperty('note');
    expect((ops[0][1] as { _id: string })._id).not.toMatch(/^(drafts|admin)\./);
    expect(logActivity).toHaveBeenCalledWith(actor, expect.objectContaining({ action: 'publish', targetType: 'redirect' }));
  });

  it('updates with a revision guard and unsets an empty note', async () => {
    sanity.client.fetch.mockResolvedValueOnce([{ _id: 'r1', _rev: 'v1', from: '/a', to: '/b', note: 'eski' }]);
    const res = await saveRedirect(actor, 'r1', { from: '/a', to: '/c', note: '' });
    expect(res).toEqual({ ok: true, id: 'r1', created: false });
    expect(sanity.transactions[0].ops[0]).toEqual([
      'patch',
      'r1',
      [
        ['ifRevisionId', 'v1'],
        ['set', { from: '/a', to: '/c', permanent: true, enabled: true }],
        ['unset', ['note']],
      ],
    ]);
  });

  it('returns field errors and writes nothing for loops and duplicates', async () => {
    sanity.client.fetch.mockResolvedValue([{ _id: 'r1', _rev: 'v1', from: '/a', to: '/b' }]);
    const loop = await saveRedirect(actor, null, { from: '/b', to: '/a' });
    expect(loop.ok).toBe(false);
    if (!loop.ok) expect(loop.fields?.to).toContain('Döngü');
    const dup = await saveRedirect(actor, null, { from: '/A', to: '/z' });
    if (!dup.ok) expect(dup.fields?.from).toContain('zaten');
    expect(sanity.transactions).toHaveLength(0);
    expect(logActivity).not.toHaveBeenCalled();
  });

  it('refuses unknown ids and private ids', async () => {
    sanity.client.fetch.mockResolvedValueOnce([]);
    expect(await saveRedirect(actor, 'missing', { from: '/a', to: '/b' })).toMatchObject({ ok: false });
    await expect(saveRedirect(actor, 'admin.user.x', { from: '/a', to: '/b' })).rejects.toThrow('Geçersiz belge kimliği');
  });

  it('maps a 409 to the conflict message', async () => {
    sanity.client.fetch.mockResolvedValueOnce([{ _id: 'r1', _rev: 'v1', from: '/a', to: '/b' }]);
    sanity.state.commitError = Object.assign(new Error('conflict'), { statusCode: 409 });
    const res = await saveRedirect(actor, 'r1', { from: '/a', to: '/c' });
    expect(res).toMatchObject({ ok: false, error: expect.stringContaining('başka yerde değişti') });
  });
});

describe('setRedirectsEnabled', () => {
  it('disables in one transaction and logs one unpublish entry', async () => {
    sanity.client.fetch.mockResolvedValueOnce([
      { _id: 'r1', _rev: 'v1', from: '/a', to: '/b' },
      { _id: 'r2', _rev: 'v2', from: '/c', to: '/d' },
    ]);
    const res = await setRedirectsEnabled(actor, ['r1', 'r2'], false);
    expect(res).toEqual({ ok: true, done: ['r1', 'r2'], failed: [] });
    expect(sanity.transactions[0].ops.map((o) => o[1])).toEqual(['r1', 'r2']);
    expect(logActivity).toHaveBeenCalledTimes(1);
    expect(logActivity).toHaveBeenCalledWith(actor, expect.objectContaining({ action: 'unpublish', label: '2 yönlendirme' }));
  });

  it('enables one at a time so a batch cannot form a loop', async () => {
    sanity.client.fetch.mockResolvedValueOnce([
      { _id: 'r1', _rev: 'v1', from: '/a', to: '/b', enabled: false },
      { _id: 'r2', _rev: 'v2', from: '/b', to: '/a', enabled: false },
    ]);
    const res = await setRedirectsEnabled(actor, ['r1', 'r2'], true);
    expect(res.done).toEqual(['r1']);
    expect(res.failed).toHaveLength(1);
    expect(res.failed[0]).toMatchObject({ id: 'r2', error: expect.stringContaining('Döngü') });
    expect(sanity.transactions[0].ops).toHaveLength(1);
  });

  it('validates the selection', async () => {
    await expect(setRedirectsEnabled(actor, 'r1', true)).rejects.toThrow('Geçersiz seçim');
    await expect(setRedirectsEnabled(actor, [], true)).rejects.toThrow('Öğe seçilmedi');
    await expect(setRedirectsEnabled(actor, ['drafts.r1'], true)).rejects.toThrow('Geçersiz belge kimliği');
  });
});

describe('trashRedirects', () => {
  it('trashes known redirects and reports unknown ones', async () => {
    sanity.client.fetch.mockResolvedValueOnce([{ _id: 'r1', _rev: 'v1', from: '/a', to: '/b' }]);
    const res = await trashRedirects(actor, ['r1', 'r9']);
    expect(trashDocument).toHaveBeenCalledWith('r1', 'redirect', actor);
    expect(res.done).toEqual(['r1']);
    expect(res.failed[0]).toMatchObject({ id: 'r9' });
  });
});
