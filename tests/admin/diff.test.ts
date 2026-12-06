import { describe, expect, it } from 'vitest';

import {
  ARRAY_ITEMS_MAX,
  diffArrays,
  diffDocuments,
  diffRefs,
  diffWords,
  sideSegments,
  tokenizeWords,
  unchangedKeys,
  WORD_DIFF_MAX_CELLS,
  wordStats,
  type WordSegment,
} from '@/lib/admin/diff';

const join = (segs: WordSegment[]) => segs.map((s) => s.text).join('');
const img = (key: string, hash: string, extra: Record<string, unknown> = {}) => ({
  _type: 'image',
  _key: key,
  asset: { _type: 'reference', _ref: `image-${hash}-100x200-jpg` },
  ...extra,
});
const ref = (key: string, id: string) => ({ _type: 'reference', _key: key, _ref: id });

describe('tokenizeWords', () => {
  it('keeps words and whitespace so joining restores the text', () => {
    const text = '  Merhaba   dünya\n\nyeni satır ';
    expect(tokenizeWords(text).join('')).toBe(text);
    expect(tokenizeWords('a b')).toEqual(['a', ' ', 'b']);
    expect(tokenizeWords('')).toEqual([]);
  });
});

describe('diffWords', () => {
  it('returns one same segment for equal text and nothing for two empty strings', () => {
    expect(diffWords('aynı metin', 'aynı metin')).toEqual([{ op: 'same', text: 'aynı metin' }]);
    expect(diffWords('', '')).toEqual([]);
  });

  it('marks a replaced word as removal then addition', () => {
    expect(diffWords('kırmızı elma tatlı', 'kırmızı armut tatlı')).toEqual([
      { op: 'same', text: 'kırmızı ' },
      { op: 'del', text: 'elma' },
      { op: 'add', text: 'armut' },
      { op: 'same', text: ' tatlı' },
    ]);
  });

  it('handles pure additions and removals at the edges', () => {
    expect(diffWords('', 'yeni metin')).toEqual([{ op: 'add', text: 'yeni metin' }]);
    expect(diffWords('eski metin', '')).toEqual([{ op: 'del', text: 'eski metin' }]);
    expect(diffWords('bir iki', 'bir iki üç')).toEqual([
      { op: 'same', text: 'bir iki' },
      { op: 'add', text: ' üç' },
    ]);
    expect(diffWords('sıfır bir iki', 'bir iki')).toEqual([
      { op: 'del', text: 'sıfır ' },
      { op: 'same', text: 'bir iki' },
    ]);
  });

  it('keeps both sides reconstructable', () => {
    const a = 'The quick brown fox jumps over the lazy dog.';
    const b = 'A quick red fox leaps over the very lazy dog!';
    const segs = diffWords(a, b);
    expect(join(sideSegments(segs, 'before'))).toBe(a);
    expect(join(sideSegments(segs, 'after'))).toBe(b);
  });

  it('folds whitespace between two changes into one removal and one addition', () => {
    const segs = diffWords('a b c', 'x y z');
    expect(segs).toEqual([
      { op: 'del', text: 'a b c' },
      { op: 'add', text: 'x y z' },
    ]);
  });

  it('falls back to one removal and one addition for huge middles', () => {
    const n = Math.ceil(Math.sqrt(WORD_DIFF_MAX_CELLS)) + 10;
    const a = Array.from({ length: n }, (_, i) => `a${i}`).join(' ');
    const b = Array.from({ length: n }, (_, i) => `b${i}`).join(' ');
    const segs = diffWords(`baş ${a} son`, `baş ${b} son`);
    expect(segs.map((s) => s.op)).toEqual(['same', 'del', 'add', 'same']);
    expect(join(sideSegments(segs, 'before'))).toBe(`baş ${a} son`);
    expect(join(sideSegments(segs, 'after'))).toBe(`baş ${b} son`);
  });

  it('counts added and removed words', () => {
    expect(wordStats(diffWords('bir iki üç', 'bir dört beş üç'))).toEqual({ added: 2, removed: 1 });
  });
});

describe('diffArrays', () => {
  it('matches image items by _key and reports added, removed, changed and reordered', () => {
    const before = [img('a', 'aa'), img('b', 'bb'), img('c', 'cc')];
    const after = [img('c', 'cc'), img('a', 'aa', { alt: 'Yeni alt' }), img('d', 'dd')];
    const d = diffArrays(before, after);
    expect(d.noun).toBe('görsel');
    expect(d.beforeCount).toBe(3);
    expect(d.afterCount).toBe(3);
    expect(d.added).toEqual([{ id: 'k:d', kind: 'image', ref: 'image-dd-100x200-jpg' }]);
    expect(d.removed).toEqual([{ id: 'k:b', kind: 'image', ref: 'image-bb-100x200-jpg' }]);
    expect(d.changedCount).toBe(1);
    expect(d.reordered).toBe(true);
  });

  it('does not flag reordering when only additions shift positions', () => {
    const d = diffArrays([img('a', 'aa'), img('b', 'bb')], [img('n', 'nn'), img('a', 'aa'), img('b', 'bb')]);
    expect(d.reordered).toBe(false);
    expect(d.added).toHaveLength(1);
    expect(d.removed).toHaveLength(0);
  });

  it('matches keyless references by target and strings by value', () => {
    const refs = diffArrays([{ _ref: 'p1' }, { _ref: 'p2' }], [{ _ref: 'p2' }, { _ref: 'p3' }]);
    expect(refs.noun).toBe('referans');
    expect(refs.added).toEqual([{ id: 'r:p3', kind: 'reference', ref: 'p3' }]);
    expect(refs.removed).toEqual([{ id: 'r:p1', kind: 'reference', ref: 'p1' }]);

    const tags = diffArrays(['moda', 'güzellik'], ['moda', 'otomotiv']);
    expect(tags.noun).toBe('etiket');
    expect(tags.added.map((i) => i.text)).toEqual(['otomotiv']);
    expect(tags.removed.map((i) => i.text)).toEqual(['güzellik']);
  });

  it('counts duplicates separately', () => {
    const d = diffArrays(['a', 'a'], ['a']);
    expect(d.removed).toHaveLength(1);
    expect(d.added).toHaveLength(0);
  });

  it('caps the listed items and counts the rest', () => {
    const after = Array.from({ length: ARRAY_ITEMS_MAX + 7 }, (_, i) => `t${i}`);
    const d = diffArrays([], after);
    expect(d.added).toHaveLength(ARRAY_ITEMS_MAX);
    expect(d.addedMore).toBe(7);
  });

  it('summarizes keyless objects by value', () => {
    const d = diffArrays([{ label: 'a', n: 1 }], [{ n: 1, label: 'a' }, { label: 'b' }]);
    expect(d.added).toHaveLength(1);
    expect(d.added[0].kind).toBe('object');
    expect(d.removed).toHaveLength(0);
  });
});

describe('diffDocuments', () => {
  const base = {
    _id: 'aiWork-1',
    _type: 'aiWork',
    _rev: 'r1',
    _updatedAt: '2026-01-01',
    brand: 'Marka',
    title: 'Eski başlık',
    slug: { _type: 'slug', current: 'eski-baslik' },
    year: 2024,
    description: { tr: 'Türkçe metin', en: 'English text' },
    images: [img('a', 'aa'), img('b', 'bb')],
    cover: img('c', 'cc'),
    client: { _type: 'reference', _ref: 'client-1' },
    credits: { photographers: [ref('p1', 'photographer-1')], aiArtists: ['Ada'] },
    orderRank: '0|a',
  };

  it('ignores system keys, ignored keys and identical documents', () => {
    expect(diffDocuments(base, { ...base, _rev: 'r2', _updatedAt: 'x' })).toEqual([]);
    expect(diffDocuments(base, { ...base, orderRank: '0|b' }, { ignore: ['orderRank'] })).toEqual([]);
    expect(diffDocuments(base, { ...base, orderRank: '0|b' })).toHaveLength(1);
  });

  it('word-diffs strings and slugs', () => {
    const d = diffDocuments(base, { ...base, title: 'Yeni başlık', slug: { _type: 'slug', current: 'yeni-baslik' } });
    expect(d.map((e) => e.path.join('.'))).toEqual(['title', 'slug']);
    const title = d[0];
    expect(title.status).toBe('changed');
    expect(title.change.type).toBe('text');
    if (title.change.type === 'text') {
      expect(title.change.segments).toEqual([
        { op: 'del', text: 'Eski' },
        { op: 'add', text: 'Yeni' },
        { op: 'same', text: ' başlık' },
      ]);
      expect(title.change.added).toBe(1);
      expect(title.change.removed).toBe(1);
    }
  });

  it('walks localized objects so only the changed language shows', () => {
    const d = diffDocuments(base, { ...base, description: { tr: 'Türkçe metin', en: 'New English text' } });
    expect(d).toHaveLength(1);
    expect(d[0].path).toEqual(['description', 'en']);
    expect(d[0].status).toBe('changed');
  });

  it('reports added and removed fields with the right status', () => {
    const d = diffDocuments(base, { ...base, agency: 'Ajans X', year: null });
    const byPath = Object.fromEntries(d.map((e) => [e.path.join('.'), e]));
    expect(byPath.agency.status).toBe('added');
    expect(byPath.agency.change.type).toBe('text');
    expect(byPath.year.status).toBe('removed');
    expect(byPath.year.change).toEqual({ type: 'value', before: '2024', after: '—' });
  });

  it('treats empty string, null and undefined as the same absence', () => {
    expect(diffDocuments({ _id: 'x', _type: 't', a: '' }, { _id: 'x', _type: 't', a: null })).toEqual([]);
    expect(diffDocuments({ _id: 'x', _type: 't' }, { _id: 'x', _type: 't', a: '' })).toEqual([]);
  });

  it('treats an empty list like an unset field, also inside objects', () => {
    expect(diffDocuments({ _id: 'x', _type: 't', tags: [] }, { _id: 'x', _type: 't' })).toEqual([]);
    expect(diffDocuments({ _id: 'x', _type: 't', tags: null }, { _id: 'x', _type: 't', tags: [] })).toEqual([]);
    expect(
      diffDocuments(
        { _id: 'x', _type: 't', credits: { photographers: [], aiArtists: [] } },
        { _id: 'x', _type: 't', credits: {} },
      ),
    ).toEqual([]);
    const cleared = diffDocuments({ _id: 'x', _type: 't', tags: ['a'] }, { _id: 'x', _type: 't', tags: [] });
    expect(cleared).toHaveLength(1);
    expect(cleared[0].status).toBe('removed');
    const filled = diffDocuments({ _id: 'x', _type: 't', tags: [] }, { _id: 'x', _type: 't', tags: ['a'] });
    expect(filled[0].status).toBe('added');
  });

  it('adds no catch-all entry for nested objects whose children differ only in ignorable ways', () => {
    const before = { _id: 'x', _type: 't', credits: { client: { _type: 'reference', _ref: 'c1' }, note: '' } };
    const after = { _id: 'x', _type: 't', credits: { client: { _type: 'reference', _ref: 'c1', _weak: true }, note: null } };
    expect(diffDocuments(before, after)).toEqual([]);
    const real = diffDocuments(before, { ...after, credits: { ...after.credits, note: 'Yeni' } });
    expect(real).toHaveLength(1);
    expect(real[0].path).toEqual(['credits', 'note']);
  });

  it('summarizes single images by asset and lists image setting changes', () => {
    const swapped = diffDocuments(base, { ...base, cover: img('c', 'zz') });
    expect(swapped[0].change).toEqual({
      type: 'image',
      before: { ref: 'image-cc-100x200-jpg' },
      after: { ref: 'image-zz-100x200-jpg' },
      details: [],
    });
    const cropped = diffDocuments(base, {
      ...base,
      cover: img('c', 'cc', { crop: { top: 0.1, bottom: 0, left: 0, right: 0 }, alt: 'Kapak' }),
    });
    expect(cropped[0].change).toMatchObject({ type: 'image', details: ['crop', 'alt'] });
    const removed = diffDocuments(base, { ...base, cover: null });
    expect(removed[0].status).toBe('removed');
    expect(removed[0].change).toMatchObject({ type: 'image', after: null });
  });

  it('compares single references by target and ignores _weak-only changes', () => {
    const d = diffDocuments(base, { ...base, client: { _type: 'reference', _ref: 'client-2' } });
    expect(d[0].change).toEqual({ type: 'reference', before: 'client-1', after: 'client-2' });
    expect(diffDocuments(base, { ...base, client: { _type: 'reference', _ref: 'client-1', _weak: true } })).toEqual([]);
  });

  it('summarizes arrays, nested ones included', () => {
    const d = diffDocuments(base, {
      ...base,
      images: [img('b', 'bb')],
      credits: { photographers: [ref('p1', 'photographer-1'), ref('p2', 'photographer-2')], aiArtists: ['Ada'] },
    });
    const paths = d.map((e) => e.path.join('.'));
    expect(paths).toEqual(['images', 'credits.photographers']);
    expect(d[0].change).toMatchObject({ type: 'array', noun: 'görsel', beforeCount: 2, afterCount: 1 });
    expect(d[1].change).toMatchObject({ type: 'array', noun: 'referans', added: [{ ref: 'photographer-2' }] });
  });

  it('reports an object that appears as added leaves', () => {
    const d = diffDocuments({ _id: 'x', _type: 't' }, { _id: 'x', _type: 't', seo: { title: 'SEO', description: 'Açıklama' } });
    expect(d.map((e) => [e.path.join('.'), e.status])).toEqual([
      ['seo.title', 'added'],
      ['seo.description', 'added'],
    ]);
  });

  it('summarizes objects deeper than maxDepth as one value', () => {
    const a = { _id: 'x', _type: 't', deep: { l2: { l3: { v: 1 } } } };
    const b = { _id: 'x', _type: 't', deep: { l2: { l3: { v: 2 } } } };
    const d = diffDocuments(a, b, { maxDepth: 2 });
    expect(d).toHaveLength(1);
    expect(d[0].path).toEqual(['deep', 'l2']);
    expect(d[0].change.type).toBe('value');
  });

  it('falls back to a value change when the shape changes', () => {
    const d = diffDocuments({ _id: 'x', _type: 't', v: 'metin' }, { _id: 'x', _type: 't', v: 5 });
    expect(d[0].change).toEqual({ type: 'value', before: 'metin', after: '5' });
    const b = diffDocuments({ _id: 'x', _type: 't', v: true }, { _id: 'x', _type: 't', v: false });
    expect(b[0].change).toEqual({ type: 'value', before: 'Evet', after: 'Hayır' });
  });

  it('keeps the key order of the after document, then keys only in before', () => {
    const d = diffDocuments({ _id: 'x', _type: 't', a: '1', z: '1' }, { _id: 'x', _type: 't', b: '2', a: '2' });
    expect(d.map((e) => e.path[0])).toEqual(['b', 'a', 'z']);
  });

  it('stops at maxEntries', () => {
    const before: Record<string, unknown> = { _id: 'x', _type: 't' };
    const after: Record<string, unknown> = { _id: 'x', _type: 't' };
    for (let i = 0; i < 20; i++) after[`f${i}`] = 'v';
    expect(diffDocuments(before, after, { maxEntries: 5 })).toHaveLength(5);
  });

  it('handles null documents', () => {
    expect(diffDocuments(null, { _id: 'x', _type: 't', a: 'b' })).toHaveLength(1);
    expect(diffDocuments({ _id: 'x', _type: 't', a: 'b' }, undefined)[0].status).toBe('removed');
  });
});

describe('unchangedKeys and diffRefs', () => {
  it('lists the untouched top-level fields', () => {
    const a = { _id: 'x', _type: 't', a: '1', b: '1', orderRank: 'r' };
    const b = { _id: 'x', _type: 't', a: '1', b: '2', orderRank: 'r' };
    const entries = diffDocuments(a, b);
    expect(unchangedKeys(a, b, entries, ['orderRank'])).toEqual(['a']);
  });

  it('collects references and assets to resolve', () => {
    const entries = diffDocuments(
      { _id: 'x', _type: 't', client: { _ref: 'c1' }, cover: img('c', 'aa'), people: [{ _ref: 'p1' }], images: [img('i', 'ii')] },
      { _id: 'x', _type: 't', client: { _ref: 'c2' }, cover: img('c', 'bb'), people: [{ _ref: 'p2' }], images: [] },
    );
    const refs = diffRefs(entries);
    expect(refs.refIds.sort()).toEqual(['c1', 'c2', 'p1', 'p2']);
    expect(refs.assetRefs.sort()).toEqual(['image-aa-100x200-jpg', 'image-bb-100x200-jpg', 'image-ii-100x200-jpg']);
  });
});
