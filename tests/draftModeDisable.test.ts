import { beforeEach, describe, expect, it, vi } from 'vitest';

const disable = vi.fn();
vi.mock('next/headers', () => ({ draftMode: async () => ({ disable, enable: vi.fn(), isEnabled: true }) }));

import { GET } from '@/app/api/draft-mode/disable/route';

const location = async (qs: string) => {
  const res = await GET(new Request(`http://localhost:3000/api/draft-mode/disable${qs}`));
  return res.headers.get('location');
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('GET /api/draft-mode/disable (open-redirect guard)', () => {
  it('turns draft mode off and goes to a same-site path', async () => {
    expect(await location('?redirect=/ai-powered/works/nike')).toBe('http://localhost:3000/ai-powered/works/nike');
    expect(await location('?redirect=%2Fabout%3Fx%3D1')).toBe('http://localhost:3000/about?x=1');
    expect(disable).toHaveBeenCalledTimes(2);
  });

  it('falls back to / without a redirect', async () => {
    expect(await location('')).toBe('http://localhost:3000/');
  });

  it.each([
    'https://evil.example/x',
    '//evil.example/x',
    '/\\evil.example/x',
    'javascript:alert(1)',
    'evil.example',
    '/x\ny',
    '/ok path',
  ])('refuses %s', async (target) => {
    expect(await location(`?redirect=${encodeURIComponent(target)}`)).toBe('http://localhost:3000/');
  });

  it('keeps an encoded backslash as a plain same-site path', async () => {
    const loc = await location(`?redirect=${encodeURIComponent('/%5Cevil.example')}`);
    expect(new URL(loc ?? '').origin).toBe('http://localhost:3000');
  });
});
