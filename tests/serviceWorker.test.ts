import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Script } from 'node:vm';

import { describe, expect, it } from 'vitest';

// public/sw.js is served as-is (no build step): it must be plain JavaScript.
const source = readFileSync(join(process.cwd(), 'public', 'sw.js'), 'utf8');

describe('public/sw.js', () => {
  it('parses as plain JavaScript (no TypeScript annotations)', () => {
    expect(() => new Script(source, { filename: 'sw.js' })).not.toThrow();
  });

  it('never caches the panel, APIs, bundles or client preview links', () => {
    for (const prefix of ["'/admin'", "'/api/'", "'/_next/'", "'/preview/'", "'/transfer'"]) expect(source).toContain(prefix);
  });

  it('is registered with the current cache version', () => {
    const version = /CACHE_NAME = 'f28-v(\d+)'/.exec(source)?.[1];
    const register = readFileSync(join(process.cwd(), 'components', 'ServiceWorkerRegister.tsx'), 'utf8');
    expect(version).toBeTruthy();
    expect(register).toContain(`/sw.js?v=${version}`);
  });
});
