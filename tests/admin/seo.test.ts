import { beforeEach, describe, expect, it, vi } from 'vitest';

import { makeClient } from './sanityMock';

const sanityFetch = vi.fn();
let sanity = makeClient();

vi.mock('@/lib/sanity.fetch', () => ({ sanityFetch: (...args: unknown[]) => sanityFetch(...args) }));
vi.mock('@/lib/cms', () => ({ getPageSeo: vi.fn() }));
vi.mock('@/lib/admin/client', () => ({ adminClient: () => sanity.client }));

import {
  buildPageMetadataFromSeoKey,
  buildPageMetadataWithExtras,
  EMPTY_SEO_EXTRAS,
  getSeoOverrideExtras,
  parseSeoExtras,
  seoOgImageResponse,
} from '@/lib/seo';
import {
  normalizeCanonical,
  ogImageUrl,
  pickLocalized,
  resolveCanonical,
  resolveWorkSeo,
  serpLengthStatus,
  serpUrlLine,
  truncateSerp,
} from '@/lib/seoFields.shared';
import { getCreativeWorkStructuredData, jsonLdString } from '@/lib/structuredData';
import {
  aiWorkSeoToForm,
  hasSeoKey,
  productionSeoToForm,
  sanitizeAiWorkSeo,
  sanitizeProductionSeo,
  withoutSeo,
} from '@/lib/admin/workSeo.shared';
import { getAiWorkSeoFromSanity } from '@/lib/sanity.aiPowered';
import { getProductionProjectSeoFromSanity } from '@/lib/sanity.productionProjects';
import { sanitizeSeoFields } from '@/app/admin/(panel)/seo/data';
import { canonicalError, SEO_EXTRAS_KEYS, SEO_PAGE_KEYS, SEO_PAGE_PATHS } from '@/app/admin/(panel)/seo/shared';

const ASSET = 'image-0123456789abcdef0123456789abcdef01234567-1200x630-jpg';
const CDN = 'https://cdn.sanity.io/images/test-project/test/0123456789abcdef-1200x630.jpg';
const seoCopy = { title: 'Production', description: 'Our production work.' };

beforeEach(() => {
  sanityFetch.mockReset();
  sanity = makeClient();
  delete process.env.NEXT_PUBLIC_SITE_URL;
});

describe('seoFields.shared', () => {
  it('rates SERP lengths', () => {
    expect(serpLengthStatus(0, 60)).toBe('empty');
    expect(serpLengthStatus(20, 60)).toBe('short');
    expect(serpLengthStatus(50, 60)).toBe('ok');
    expect(serpLengthStatus(60, 60)).toBe('ok');
    expect(serpLengthStatus(61, 60)).toBe('long');
  });

  it('accepts site paths and http(s) URLs as canonical, nothing else', () => {
    expect(normalizeCanonical(' /production ')).toBe('/production');
    expect(normalizeCanonical('https://example.com/a')).toBe('https://example.com/a');
    expect(normalizeCanonical('//evil.example')).toBeNull();
    expect(normalizeCanonical('javascript:alert(1)')).toBeNull();
    expect(normalizeCanonical('/with space')).toBeNull();
    expect(normalizeCanonical('')).toBeNull();
    expect(normalizeCanonical(42)).toBeNull();
  });

  it('resolves canonical paths against the site URL', () => {
    expect(resolveCanonical('/', 'https://www.f28.com.tr')).toBe('https://www.f28.com.tr');
    expect(resolveCanonical('/about', 'https://www.f28.com.tr')).toBe('https://www.f28.com.tr/about');
    expect(resolveCanonical('https://x.test/y', 'https://www.f28.com.tr')).toBe('https://x.test/y');
    expect(resolveCanonical('nope', 'https://www.f28.com.tr')).toBeNull();
  });

  it('sizes Sanity share images to 1200x630 and leaves other URLs alone', () => {
    expect(ogImageUrl(`${CDN}?w=10`)).toBe(`${CDN}?w=1200&h=630&fit=crop&auto=format&q=85`);
    expect(ogImageUrl('https://other.test/a.jpg')).toBe('https://other.test/a.jpg');
    expect(ogImageUrl(null)).toBeNull();
  });

  it('formats the URL line and truncates at a word boundary', () => {
    expect(serpUrlLine('https://www.f28.com.tr/ai-powered/works/puma')).toBe('f28.com.tr › ai-powered › works › puma');
    const long = 'word '.repeat(40);
    const cut = truncateSerp(long, 60);
    expect(cut.endsWith(' …')).toBe(true);
    expect(cut.length).toBeLessThanOrEqual(62);
    expect(truncateSerp('short', 60)).toBe('short');
  });

  it('keeps every fallback when a work has no SEO values', () => {
    const fallback = { title: 'PUMA — Speedcat', description: 'Desc', image: CDN };
    expect(resolveWorkSeo(null, fallback)).toEqual(fallback);
    expect(resolveWorkSeo({ title: '  ', description: '', ogImage: null }, fallback)).toEqual(fallback);
  });

  it('overrides field by field', () => {
    const fallback = { title: 'A — B', description: 'Desc', image: CDN };
    const r = resolveWorkSeo({ title: ' Custom   title ', ogImage: `${CDN}?x=1` }, fallback);
    expect(r.title).toBe('Custom title');
    expect(r.description).toBe('Desc');
    expect(r.image).toBe(`${CDN}?w=1200&h=630&fit=crop&auto=format&q=85`);
    // Non-https share image is ignored
    expect(resolveWorkSeo({ ogImage: 'http://x.test/a.jpg' }, fallback).image).toBe(CDN);
    expect(resolveWorkSeo(null, { title: 't', description: 'd' }).image).toBeUndefined();
  });

  it('picks one language without falling back to the other', () => {
    expect(pickLocalized({ tr: 'Merhaba', en: '' }, 'tr')).toBe('Merhaba');
    expect(pickLocalized({ tr: 'Merhaba' }, 'en')).toBeUndefined();
    expect(pickLocalized(null, 'en')).toBeUndefined();
  });
});

describe('seoOverride extras in page metadata', () => {
  it('parses only valid extras', () => {
    expect(parseSeoExtras(null)).toEqual(EMPTY_SEO_EXTRAS);
    expect(parseSeoExtras({ ogImage: 'http://x', noindex: 'yes', canonical: '//x' })).toEqual(EMPTY_SEO_EXTRAS);
    expect(parseSeoExtras({ ogImage: CDN, noindex: true, canonical: '/production' })).toEqual({
      ogImage: CDN,
      noindex: true,
      canonical: '/production',
    });
  });

  it('renders exactly the old metadata when no extras are set', () => {
    const before = buildPageMetadataFromSeoKey('en', 'production', '/production', undefined, seoCopy);
    const after = buildPageMetadataWithExtras('en', 'production', '/production', undefined, seoCopy, EMPTY_SEO_EXTRAS);
    expect(after).toEqual(before);
  });

  it('applies the share image', () => {
    const meta = buildPageMetadataWithExtras('en', 'production', '/production', undefined, seoCopy, {
      ...EMPTY_SEO_EXTRAS,
      ogImage: CDN,
    });
    expect(meta.openGraph?.images).toEqual([{ url: ogImageUrl(CDN) }]);
    expect(meta.twitter?.images).toEqual([ogImageUrl(CDN)]);
  });

  it('applies noindex (robots, no alternates, no canonical)', () => {
    const meta = buildPageMetadataWithExtras('en', 'about', '/about', undefined, seoCopy, {
      ogImage: null,
      noindex: true,
      canonical: '/production',
    });
    expect(meta.robots).toEqual({ index: false, follow: true });
    expect(meta.alternates).toBeUndefined();
  });

  it('applies the canonical override and keeps the language alternates', () => {
    const meta = buildPageMetadataWithExtras('tr', 'about', '/about', undefined, seoCopy, {
      ...EMPTY_SEO_EXTRAS,
      canonical: '/production',
    });
    expect(meta.alternates?.canonical).toBe('https://www.f28.com.tr/production');
    expect(meta.alternates?.languages).toBeDefined();
  });

  it('lets code overrides win over the extras', () => {
    const meta = buildPageMetadataWithExtras(
      'en',
      'home',
      '/home-v1',
      { noIndex: false, image: 'https://code.test/og.png' },
      seoCopy,
      { ogImage: CDN, noindex: true, canonical: null },
    );
    expect(meta.robots).toBeUndefined();
    expect(meta.openGraph?.images).toEqual([{ url: 'https://code.test/og.png' }]);
  });

  it('never throws when the extras read fails', async () => {
    sanityFetch.mockRejectedValueOnce(new Error('down'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(getSeoOverrideExtras('about')).resolves.toEqual(EMPTY_SEO_EXTRAS);
    spy.mockRestore();
    sanityFetch.mockResolvedValueOnce({ ogImage: CDN, noindex: true, canonical: '/x' });
    await expect(getSeoOverrideExtras('about')).resolves.toEqual({ ogImage: CDN, noindex: true, canonical: '/x' });
    expect(sanityFetch.mock.calls[1][1]).toEqual({ pageKey: 'about' });
  });
});

describe('seoOgImageResponse (opengraph-image routes)', () => {
  it('returns null without an image and never proxies a non-Sanity URL', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    sanityFetch.mockResolvedValueOnce(null);
    await expect(seoOgImageResponse('about')).resolves.toBeNull();
    sanityFetch.mockResolvedValueOnce({ ogImage: 'https://evil.test/x.png' });
    await expect(seoOgImageResponse('about')).resolves.toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('streams the Sanity image as a 1200x630 PNG and falls back on a failed fetch', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('png-bytes', { status: 200 }))
      .mockResolvedValueOnce(new Response('nope', { status: 404 }));
    sanityFetch.mockResolvedValue({ ogImage: CDN });
    const res = await seoOgImageResponse('about');
    expect(res?.headers.get('content-type')).toBe('image/png');
    expect(String(fetchSpy.mock.calls[0][0])).toContain('w=1200&h=630&fit=crop&fm=png');
    await expect(seoOgImageResponse('about')).resolves.toBeNull();
    fetchSpy.mockRestore();
    sanityFetch.mockReset();
  });
});

describe('work SEO fetchers', () => {
  it('query by id and never throw', async () => {
    sanityFetch.mockResolvedValueOnce({ title: 'T' });
    await expect(getAiWorkSeoFromSanity('abc123')).resolves.toEqual({ title: 'T' });
    expect(sanityFetch.mock.calls[0][1]).toEqual({ id: 'abc123' });

    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    sanityFetch.mockRejectedValueOnce(new Error('down'));
    await expect(getProductionProjectSeoFromSanity('p1')).resolves.toBeNull();
    spy.mockRestore();

    await expect(getAiWorkSeoFromSanity('bad id"]')).resolves.toBeNull();
    expect(sanityFetch).toHaveBeenCalledTimes(2);
  });
});

describe('CreativeWork JSON-LD', () => {
  it('builds the schema and leaves empty fields out', () => {
    const ld = getCreativeWorkStructuredData('https://www.f28.com.tr', {
      url: 'https://www.f28.com.tr/production/works/x',
      name: 'Brand — Title',
      images: [CDN, '/relative.jpg'],
      creators: ['Ayşe', ''],
      brand: 'Brand',
      year: 2025,
    });
    expect(ld['@type']).toBe('CreativeWork');
    expect(ld.image).toBe(CDN);
    expect(ld.creator).toEqual([{ '@type': 'Person', name: 'Ayşe' }]);
    expect(ld.about).toEqual({ '@type': 'Brand', name: 'Brand' });
    expect(ld.dateCreated).toBe('2025');
    expect('description' in ld).toBe(false);
    expect('keywords' in ld).toBe(false);
  });

  it('escapes "<" so CMS text cannot close the script tag', () => {
    const out = jsonLdString({ name: '</script><script>alert(1)</script>' });
    expect(out).not.toContain('<');
    expect(JSON.parse(out)).toEqual({ name: '</script><script>alert(1)</script>' });
  });
});

describe('admin work SEO whitelist', () => {
  const image = { _type: 'image', _key: 'k1', asset: { _type: 'reference', _ref: ASSET } };

  it('cleans the aiWork seo object and unsets it when empty', () => {
    expect(sanitizeAiWorkSeo({ title: '  ', description: '', ogImage: null })).toBeNull();
    expect(sanitizeAiWorkSeo('nope')).toBeNull();
    const out = sanitizeAiWorkSeo({ title: ' A   b ', description: 'd'.repeat(6000), ogImage: image, evil: 1 });
    expect(out).toEqual({
      title: 'A b',
      description: 'd'.repeat(5000),
      ogImage: { _type: 'image', asset: { _type: 'reference', _ref: ASSET } },
    });
    expect(sanitizeAiWorkSeo({ ogImage: { asset: { _ref: 'image-bad' } } })).toBeNull();
  });

  it('cleans the localized productionProject seo object', () => {
    expect(sanitizeProductionSeo({ title: { tr: ' ', en: '' } })).toBeNull();
    const out = sanitizeProductionSeo({ title: { tr: 'Başlık', en: 'x'.repeat(600) }, description: { en: 'Desc' } });
    expect(out).toEqual({
      title: { _type: 'localizedString', tr: 'Başlık', en: 'x'.repeat(500) },
      description: { _type: 'localizedText', en: 'Desc' },
    });
  });

  it('loads forms from raw values', () => {
    expect(aiWorkSeoToForm(null)).toEqual({ title: '', description: '', ogImage: null });
    expect(aiWorkSeoToForm({ title: 'T', ogImage: image }).ogImage?.asset._ref).toBe(ASSET);
    expect(productionSeoToForm({ title: { tr: 'T' } })).toEqual({ title: { tr: 'T' }, description: null, ogImage: null });
  });

  it('keeps Studio text longer than the typing limits (no silent clipping on the next save)', () => {
    const long = 't'.repeat(120);
    const longDesc = 'd'.repeat(400);
    expect(aiWorkSeoToForm({ title: long, description: longDesc })).toMatchObject({ title: long, description: longDesc });
    expect(sanitizeAiWorkSeo(aiWorkSeoToForm({ title: long, description: longDesc }))).toEqual({
      title: long,
      description: longDesc,
    });
    expect(productionSeoToForm({ title: { en: long } }).title).toEqual({ en: long });
  });

  it('splits the seo key from the module fields', () => {
    expect(hasSeoKey({ seo: null })).toBe(true);
    expect(hasSeoKey({ brand: 'x' })).toBe(false);
    expect(withoutSeo({ brand: 'x', seo: { title: 'y' } })).toEqual({ brand: 'x' });
  });
});

describe('seoOverride editor whitelist', () => {
  it('keeps extras only when set', () => {
    const out = sanitizeSeoFields({
      pageKey: 'about',
      ogImage: { _key: 'a', asset: { _ref: ASSET } },
      noindex: true,
      canonical: ' /production ',
    });
    expect(out).toEqual({
      pageKey: 'about',
      ogImage: { _type: 'image', asset: { _type: 'reference', _ref: ASSET } },
      noindex: true,
      canonical: '/production',
    });
    expect(sanitizeSeoFields({ ogImage: null, noindex: false, canonical: '' })).toEqual({
      ogImage: null,
      noindex: null,
      canonical: null,
    });
  });

  it('stores a half-typed canonical but flags it', () => {
    expect(sanitizeSeoFields({ canonical: 'htt' })).toEqual({ canonical: 'htt' });
    expect(canonicalError('htt')).toMatch(/Kanonik/);
    expect(canonicalError('')).toBeUndefined();
    expect(canonicalError('https://x.test/a')).toBeUndefined();
  });

  it('has a preview path for every page key and extras only for single pages', () => {
    for (const p of SEO_PAGE_KEYS) expect(SEO_PAGE_PATHS[p.value]).toMatch(/^\//);
    expect(SEO_EXTRAS_KEYS).not.toContain('photographer');
    expect(SEO_EXTRAS_KEYS).not.toContain('notFound');
  });
});
