import { describe, expect, it } from 'vitest';

import { ABOUT_PAGE_PROJECTION } from '@/lib/aboutPage.shared';
import { getPageDoc, PAGE_DOCS, sanitizePageFields, type PageField } from '@/lib/admin/pageFields';
import { aboutPageCopy } from '@/sanity/schemas/aboutPageCopy';

const NAME_RE = /^[A-Za-z][A-Za-z0-9_]*$/;

function names(fields: PageField[] | undefined): string[] {
  return (fields ?? []).map((f) => f.name);
}

describe('PAGE_DOCS', () => {
  it('has unique types, valid field names and known groups', () => {
    const types = PAGE_DOCS.map((d) => d.type);
    expect(new Set(types).size).toBe(types.length);
    for (const doc of PAGE_DOCS) {
      const groups = new Set(doc.groups.map((g) => g.id));
      expect(new Set(names(doc.fields)).size).toBe(doc.fields.length);
      for (const f of doc.fields) {
        expect(f.name).toMatch(NAME_RE);
        if (f.group) expect(groups.has(f.group)).toBe(true);
        for (const sub of f.fields ?? []) expect(sub.name).toMatch(NAME_RE);
      }
    }
  });
});

describe('aboutPageCopy config', () => {
  const config = getPageDoc('aboutPageCopy');

  it('is editable from /admin/pages and previews /about', () => {
    expect(config).toBeDefined();
    expect(config?.previewHref).toBe('/about');
  });

  it('mirrors the Sanity schema field by field', () => {
    const schemaFields = aboutPageCopy.fields as unknown as { name: string; type: string; fields?: { name: string; type: string }[] }[];
    expect(names(config?.fields).sort()).toEqual(schemaFields.map((f) => f.name).sort());
    for (const f of config?.fields ?? []) {
      const s = schemaFields.find((x) => x.name === f.name)!;
      expect(f.type).toBe(s.type);
      if (f.fields) {
        expect(names(f.fields).sort()).toEqual((s.fields ?? []).map((x) => x.name).sort());
        for (const sub of f.fields) expect(sub.type).toBe(s.fields!.find((x) => x.name === sub.name)!.type);
      }
    }
  });

  it('reads every configured field on the public page', () => {
    for (const f of config?.fields ?? []) expect(ABOUT_PAGE_PROJECTION).toContain(f.name);
    for (const sub of config?.fields.find((f) => f.name === 'stats')?.fields ?? []) {
      expect(ABOUT_PAGE_PROJECTION).toContain(sub.name);
    }
  });

  it('sanitizes nested localized stats and unsets empty fields', () => {
    const out = sanitizePageFields(config!.fields, {
      heading: { tr: ' Başlık ', en: '' },
      description: { tr: '', en: '' },
      stats: { projectsValue: ' 1200+ ', projectsLabel: { en: 'Projects' }, artistsLabel: { tr: '' }, evil: 'x' },
      notAField: 'x',
    });
    expect(out).toEqual({
      heading: { _type: 'localizedString', tr: 'Başlık' },
      description: null,
      stats: { projectsValue: '1200+', projectsLabel: { _type: 'localizedString', en: 'Projects' } },
    });
  });
});
