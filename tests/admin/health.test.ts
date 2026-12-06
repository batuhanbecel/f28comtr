// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const fetch = vi.fn();
vi.mock('@/lib/admin/client', () => ({ adminClient: () => ({ fetch }), hasWriteToken: () => true }));

const historyFetch = vi.fn();
vi.mock('@/lib/admin/revisions', () => ({ historyFetch: (...a: unknown[]) => historyFetch(...a) }));

import {
  countByStatus,
  ENV_SPECS,
  evaluateCron,
  evaluateEnv,
  evaluateQuota,
  evaluateRevalidateSecret,
  evaluateSmtp,
  findMissingEn,
  linkList,
  LINK_LIMIT,
  parseQuota,
  runCheck,
  runHealthChecks,
} from '@/lib/admin/health';

const NOW = new Date('2026-12-05T10:00:00.000Z');

const fullEnv = (): Record<string, string> =>
  Object.fromEntries(ENV_SPECS.map((s) => [s.name, `secret-value-${s.name}-`.padEnd(40, 'x')]));

beforeEach(() => {
  fetch.mockReset();
  historyFetch.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('evaluateEnv', () => {
  it('is ok when everything is set', () => {
    expect(evaluateEnv(fullEnv()).status).toBe('ok');
  });

  it('reports missing required names as error and never echoes values', () => {
    const env = fullEnv();
    delete env.CRON_SECRET;
    env.ADMIN_PASSWORD = 'short';
    const r = evaluateEnv(env);
    expect(r.status).toBe('error');
    expect(r.details).toContain('Eksik: CRON_SECRET');
    expect(r.details?.some((d) => d.startsWith('Kısa: ADMIN_PASSWORD'))).toBe(true);
    const text = JSON.stringify(r);
    expect(text).not.toContain('secret-value');
    expect(text).not.toContain('short');
  });

  it('only warns when the site URL or the webhook secret is missing (both have fallbacks)', () => {
    const env = fullEnv();
    delete env.NEXT_PUBLIC_SITE_URL;
    delete env.SANITY_REVALIDATE_SECRET;
    expect(evaluateEnv(env).status).toBe('warn');
  });

  it('only warns for recommended names', () => {
    const env = fullEnv();
    delete env.CONTACT_SMTP_PASS;
    const r = evaluateEnv(env);
    expect(r.status).toBe('warn');
    expect(r.details).toEqual(['Önerilen, eksik: CONTACT_SMTP_PASS']);
  });

  it('treats whitespace as missing', () => {
    const env = fullEnv();
    env.SANITY_API_WRITE_TOKEN = '   ';
    expect(evaluateEnv(env).details).toContain('Eksik: SANITY_API_WRITE_TOKEN');
  });
});

describe('settings evaluators', () => {
  it('smtp: error without user/pass, default recipient note without CONTACT_TO', () => {
    expect(evaluateSmtp({}).status).toBe('error');
    const r = evaluateSmtp({ CONTACT_SMTP_USER: 'a', CONTACT_SMTP_PASS: 'b' });
    expect(r.status).toBe('ok');
    expect(r.summary).toContain('info@f28.com.tr');
  });

  it('revalidate secret: warn when missing', () => {
    expect(evaluateRevalidateSecret({}).status).toBe('warn');
    expect(evaluateRevalidateSecret({ SANITY_REVALIDATE_SECRET: 'x' }).status).toBe('ok');
  });

  it('cron: error without secret, warn when never ran or stale, ok when fresh', () => {
    expect(evaluateCron({}, false, NOW).status).toBe('error');
    expect(evaluateCron({}, true, NOW).status).toBe('warn');
    expect(evaluateCron({ lastCronAt: '2026-12-02T03:00:00.000Z' }, true, NOW).status).toBe('warn');
    const ok = evaluateCron({ lastCronAt: '2026-12-05T03:00:00.000Z', lastSweepAt: '2026-12-05T09:59:00.000Z' }, true, NOW);
    expect(ok.status).toBe('ok');
    expect(ok.details).toHaveLength(2);
  });

  it('cron: ignores an invalid date', () => {
    expect(evaluateCron({ lastCronAt: 'nope' }, true, NOW).status).toBe('warn');
  });
});

describe('quota', () => {
  it('parses ADMIN_DOC_QUOTA with a 10 000 default', () => {
    expect(parseQuota(undefined)).toBe(10_000);
    expect(parseQuota('abc')).toBe(10_000);
    expect(parseQuota('0')).toBe(10_000);
    expect(parseQuota('25000')).toBe(25_000);
  });

  it('thresholds at 80 % and 95 %', () => {
    expect(evaluateQuota(100, 10_000).status).toBe('ok');
    expect(evaluateQuota(8_000, 10_000).status).toBe('warn');
    expect(evaluateQuota(9_500, 10_000).status).toBe('error');
  });
});

describe('findMissingEn', () => {
  it('finds tr-only localized strings, nested and in arrays', () => {
    const doc = {
      _id: 'x',
      heroTitle: { _type: 'localizedString', tr: 'Merhaba', en: '' },
      intro: { _type: 'localizedText', tr: 'Metin', en: 'Text' },
      empty: { _type: 'localizedString', tr: '', en: '' },
      steps: [{ _key: 'k1', title: { tr: 'Adım' } }, { _key: 'k2', title: { tr: 'Adım', en: 'Step' } }],
    };
    expect(findMissingEn(doc)).toEqual(['heroTitle', 'steps[k1].title']);
  });

  it('handles the seoOverride shape (tr/en objects)', () => {
    const doc = { _id: 'seo', pageKey: 'home', tr: { title: 'Başlık', description: 'Açıklama' }, en: { title: 'Title' } };
    expect(findMissingEn(doc)).toEqual(['description']);
  });

  it('ignores non-objects', () => {
    expect(findMissingEn(null)).toEqual([]);
    expect(findMissingEn('tr')).toEqual([]);
  });
});

describe('runner', () => {
  const meta = { id: 'x', section: 'content' as const, title: 'X' };

  it('turns a throw into an error row', async () => {
    const r = await runCheck(meta, () => {
      throw new Error('boom');
    });
    expect(r).toMatchObject({ id: 'x', status: 'error', summary: 'Kontrol çalıştırılamadı.' });
  });

  it('times out slow checks', async () => {
    const r = await runCheck(meta, () => new Promise(() => undefined), 20);
    expect(r.status).toBe('error');
    expect(r.summary).toContain('yanıt vermedi');
  });

  it('linkList dedupes drafts and caps with more', () => {
    const rows = Array.from({ length: LINK_LIMIT + 3 }, (_, i) => ({ _id: `w${i}`, _type: 'aiWork', label: `İş ${i}` }));
    rows.push({ _id: 'drafts.w0', _type: 'aiWork', label: 'İş 0' });
    const r = linkList(rows);
    expect(r.links).toHaveLength(LINK_LIMIT);
    expect(r.more).toBe(3);
    expect(r.links?.[0]).toEqual({ label: 'AI çalışma: İş 0', href: '/admin/ai-works/w0' });
  });

  it('countByStatus', () => {
    expect(
      countByStatus([
        { ...meta, status: 'ok', summary: '' },
        { ...meta, status: 'error', summary: '' },
        { ...meta, status: 'error', summary: '' },
      ]),
    ).toEqual({ ok: 1, warn: 0, error: 2 });
  });
});

describe('runHealthChecks', () => {
  it('returns every check even when Sanity and History fail', async () => {
    fetch.mockRejectedValue(new Error('network'));
    historyFetch.mockRejectedValue(new Error('network'));
    const checks = await runHealthChecks(fullEnv(), NOW);
    expect(checks).toHaveLength(13);
    expect(checks.find((c) => c.id === 'env')?.status).toBe('ok');
    expect(checks.find((c) => c.id === 'sanity')?.status).toBe('error');
    expect(checks.find((c) => c.id === 'history')?.status).toBe('error');
  });

  it('builds content rows from query results without writing', async () => {
    fetch.mockImplementation(async (query: string) => {
      if (query.includes('"users"')) return { cron: 1, users: 2 };
      if (query.includes('lastCronAt')) return { lastCronAt: '2026-12-05T03:00:00.000Z' };
      if (query.includes('sanity.imageAsset')) return 4;
      if (query.includes('{...')) return [{ _id: 'contactPageCopy', _type: 'contactPageCopy', label: null, title: { tr: 'İletişim' } }];
      if (query.includes('"aiWork", "productionProject"')) return [];
      if (query.includes('drafts.**') && query.includes('_updatedAt')) return [{ _id: 'drafts.w1', _type: 'aiWork', label: 'Eski' }];
      if (query.includes('adminSchedule')) return 0;
      if (query.includes('adminTrash')) return { soon: 2, total: 5 };
      if (query === 'count(*)') return 120;
      throw new Error(`unexpected ${query}`);
    });
    historyFetch.mockResolvedValue(new Response('', { status: 200 }));
    const checks = await runHealthChecks(fullEnv(), NOW);
    const by = (id: string) => checks.find((c) => c.id === id);
    expect(by('sanity')?.status).toBe('ok');
    expect(by('history')?.status).toBe('ok');
    expect(by('cron')?.status).toBe('ok');
    expect(by('alt')).toMatchObject({ status: 'warn', links: [{ href: '/admin/media?status=noalt' }] });
    expect(by('en')?.links?.[0].href).toBe('/admin/pages/contactPageCopy');
    expect(by('noimages')?.status).toBe('ok');
    expect(by('drafts')).toMatchObject({ status: 'warn', links: [{ href: '/admin/ai-works/w1' }] });
    expect(by('schedules')?.status).toBe('ok');
    expect(by('trash')?.status).toBe('warn');
    expect(by('quota')?.status).toBe('ok');
    // A missing `images` field must still match (count(null) is null in GROQ).
    const noImagesQuery = fetch.mock.calls.map(([q]) => String(q)).find((q) => q.includes('"aiWork", "productionProject"'));
    expect(noImagesQuery).toContain('count(coalesce(images[defined(asset)], [])) == 0');
    // Every client call was a read.
    for (const [q] of fetch.mock.calls) expect(String(q)).not.toMatch(/create|patch|delete/i);
  });
});
