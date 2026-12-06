import { beforeEach, describe, expect, it, vi } from 'vitest';

const sanityFetch = vi.fn();
vi.mock('@/lib/sanity.fetch', () => ({ sanityFetch: (...args: unknown[]) => sanityFetch(...args) }));

import { resolveAboutBrands, resolveAboutCopy, type AboutPageDoc } from '@/lib/aboutPage.shared';
import { adminHrefFor, editCapabilityFor, publicHrefFor, TYPE_LABELS } from '@/lib/admin/routes';
import { pathsForDocument } from '@/lib/revalidatePaths';
import { getAboutPageDoc } from '@/lib/sanity.aboutPage';
import { translations } from '@/lib/translations';

const production = {
  stats: { projects: 'Projeler', brands: 'Markalar' },
  statsValues: { projects: '1000+', brands: '150+', sinceYear: '2008' },
};
const fallback = { production, photographerCount: 12 };

beforeEach(() => sanityFetch.mockReset());

describe('resolveAboutCopy', () => {
  it('renders today’s copy when there is no document', () => {
    for (const lang of ['tr', 'en'] as const) {
      const t = translations[lang].about;
      const copy = resolveAboutCopy(null, lang, fallback);
      expect(copy.hero).toEqual({ label: t.sectionLabel, title: t.heading, description: t.description });
      expect(copy.statsLabel).toBe(t.statsLabel);
      expect(copy.statsHeading).toBe(t.statsHeading);
      expect(copy.clientsLabel).toBe(t.whoWeWorkWith);
      expect(copy.clientsHeading).toBe(t.clientsHeading);
      expect(copy.partnersLabel).toBe(t.collaborationsLabel);
      expect(copy.partnersHeading).toBe(t.partnerAgencies);
    }
    // Same order and values AboutStats rendered before the CMS fields existed.
    expect(resolveAboutCopy(null, 'tr', fallback).stats).toEqual([
      { value: '1000+', label: 'Projeler' },
      { value: '150+', label: 'Markalar' },
      { value: '12', label: 'Sanatçı' },
      { value: '2008', label: 'Kuruluş, İstanbul' },
    ]);
    expect(resolveAboutCopy({}, 'en', fallback).stats[2]).toEqual({ value: '12', label: 'Artists' });
    expect(resolveAboutCopy({}, 'en', fallback).stats[3].label).toBe('Founded in Istanbul');
  });

  it('overrides field by field and ignores blank values', () => {
    const doc: AboutPageDoc = {
      heading: { tr: 'Yeni başlık', en: '   ' },
      stats: { projectsValue: ' 1200+ ', artistsValue: '', sinceLabel: { en: 'Since' } },
      partnersHeading: { en: 'Agencies' },
    };
    const tr = resolveAboutCopy(doc, 'tr', fallback);
    expect(tr.hero.title).toBe('Yeni başlık');
    expect(tr.hero.label).toBe(translations.tr.about.sectionLabel);
    expect(tr.stats[0]).toEqual({ value: '1200+', label: 'Projeler' });
    expect(tr.stats[2].value).toBe('12');
    expect(tr.stats[3].label).toBe('Kuruluş, İstanbul');
    expect(tr.partnersHeading).toBe(translations.tr.about.partnerAgencies);

    const en = resolveAboutCopy(doc, 'en', fallback);
    // No cross-language fallback: an empty EN heading keeps the EN default.
    expect(en.hero.title).toBe(translations.en.about.heading);
    expect(en.stats[3].label).toBe('Since');
    expect(en.partnersHeading).toBe('Agencies');
  });

  it('resolves the logo-wall labels on their own', () => {
    expect(resolveAboutBrands(null, 'en')).toEqual({
      clientsLabel: translations.en.about.whoWeWorkWith,
      clientsHeading: translations.en.about.clientsHeading,
      partnersLabel: translations.en.about.collaborationsLabel,
      partnersHeading: translations.en.about.partnerAgencies,
    });
    expect(resolveAboutBrands({ clientsLabel: { tr: 'Markalar' } }, 'tr').clientsLabel).toBe('Markalar');
  });
});

describe('getAboutPageDoc', () => {
  it('reads the singleton and falls back to null on failure', async () => {
    sanityFetch.mockResolvedValueOnce({ heading: { tr: 'X' } });
    await expect(getAboutPageDoc()).resolves.toEqual({ heading: { tr: 'X' } });
    expect(String(sanityFetch.mock.calls[0][0])).toContain('_id == "aboutPageCopy"');

    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    sanityFetch.mockRejectedValueOnce(new Error('down'));
    await expect(getAboutPageDoc()).resolves.toBeNull();
    spy.mockRestore();
  });
});

describe('aboutPageCopy wiring', () => {
  it('revalidates /about and routes to the page editor', () => {
    expect(pathsForDocument({ _type: 'aboutPageCopy' })).toEqual(['/about']);
    expect(adminHrefFor('aboutPageCopy', 'aboutPageCopy')).toBe('/admin/pages/aboutPageCopy');
    expect(publicHrefFor('aboutPageCopy')).toBe('/about');
    expect(editCapabilityFor('aboutPageCopy')).toBe('pages.edit');
    expect(TYPE_LABELS.aboutPageCopy).toBe('Hakkımızda sayfası');
  });
});
