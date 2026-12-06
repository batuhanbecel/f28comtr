// @vitest-environment node
import { describe, expect, it } from 'vitest';

import {
  backupFilename,
  createExportFilter,
  exportUrl,
  isPrivateId,
  keepExportLine,
  lineId,
  restoreCommands,
} from '@/lib/admin/backup';

const line = (doc: Record<string, unknown>) => JSON.stringify(doc);

async function runFilter(chunks: string[], includePrivate: boolean) {
  const enc = new TextEncoder();
  const stats = { kept: 0, dropped: 0 };
  const source = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of chunks) controller.enqueue(enc.encode(c));
      controller.close();
    },
  });
  const text = await new Response(source.pipeThrough(createExportFilter(includePrivate, stats))).text();
  return { text, stats };
}

describe('line helpers', () => {
  it('reads the _id or null', () => {
    expect(lineId(line({ _id: 'a', _type: 'x' }))).toBe('a');
    expect(lineId('{bad json')).toBeNull();
    expect(lineId('[]')).toBeNull();
    expect(lineId('null')).toBeNull();
  });

  it('private ids', () => {
    expect(isPrivateId('admin.user.1')).toBe(true);
    expect(isPrivateId('drafts.admin.x')).toBe(true);
    expect(isPrivateId('adminFoo')).toBe(false);
    expect(isPrivateId('aiWork-1')).toBe(false);
    expect(isPrivateId('versions.r1.admin.user.1')).toBe(true);
    expect(isPrivateId('versions.r1.aiWork-1')).toBe(false);
    expect(isPrivateId('drafts.aiWork-admin.x')).toBe(false);
  });

  it('keepExportLine drops admin.* unless full, always drops system docs and junk', () => {
    expect(keepExportLine(line({ _id: 'aiWork-1' }), false)).toBe(true);
    expect(keepExportLine(line({ _id: 'drafts.aiWork-1' }), false)).toBe(true);
    expect(keepExportLine(line({ _id: 'admin.user.1' }), false)).toBe(false);
    expect(keepExportLine(line({ _id: 'admin.user.1' }), true)).toBe(true);
    expect(keepExportLine(line({ _id: '_.groups.public' }), true)).toBe(false);
    expect(keepExportLine('garbage', true)).toBe(false);
  });
});

describe('createExportFilter', () => {
  const docs = [
    line({ _id: 'aiWork-1', _type: 'aiWork', title: 'Bir' }),
    line({ _id: 'admin.user.abc', _type: 'adminUser', passwordHash: 'h' }),
    line({ _id: 'image-1', _type: 'sanity.imageAsset' }),
    line({ _id: 'admin.log.2026-12-05', _type: 'adminLogDay' }),
  ];
  const ndjson = `${docs.join('\n')}\n`;

  it('removes admin.* documents by default, across chunk boundaries', async () => {
    // Split mid-line and mid-multibyte character to exercise the carry-over.
    const bytes = new TextEncoder().encode(ndjson);
    const cut = [7, 31, 64, 90];
    const dec = new TextDecoder();
    const chunks: string[] = [];
    let prev = 0;
    for (const c of [...cut, bytes.length]) {
      chunks.push(dec.decode(bytes.slice(prev, c), { stream: true }));
      prev = c;
    }
    const { text, stats } = await runFilter(chunks, false);
    expect(text).toBe(`${docs[0]}\n${docs[2]}\n`);
    expect(stats).toEqual({ kept: 2, dropped: 2 });
    expect(text).not.toContain('passwordHash');
  });

  it('keeps admin.* for a full export and flushes a last line without newline', async () => {
    const { text, stats } = await runFilter([docs.join('\n')], true);
    expect(text).toBe(`${docs.join('\n')}\n`);
    expect(stats.kept).toBe(4);
  });

  it('keeps multibyte text intact when split inside a character', async () => {
    const doc = line({ _id: 'aiWork-2', title: 'Çiçek ğüşiöç' });
    const bytes = new TextEncoder().encode(`${doc}\n`);
    const idx = bytes.indexOf(0xc3) + 1; // inside "Ç"
    const source = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, idx));
        controller.enqueue(bytes.slice(idx));
        controller.close();
      },
    });
    const text = await new Response(source.pipeThrough(createExportFilter(false))).text();
    expect(text).toBe(`${doc}\n`);
  });
});

describe('naming and commands', () => {
  it('dated filename in Istanbul time', () => {
    const now = new Date('2026-12-05T21:30:00.000Z'); // 00:30 next day in Istanbul
    expect(backupFilename('production', now, false)).toBe('f28-production-2026-12-06-0030.ndjson');
    expect(backupFilename('production', now, true)).toBe('f28-production-2026-12-06-0030-tam.ndjson');
    expect(backupFilename('../x"y', now, false)).toBe('f28-xy-2026-12-06-0030.ndjson');
  });

  it('export url uses the project and dataset', () => {
    expect(exportUrl()).toBe('https://test-project.api.sanity.io/v2025-01-01/data/export/test');
  });

  it('restore commands name the dataset', () => {
    const c = restoreCommands('production');
    expect(c.replace).toContain('sanity dataset import');
    expect(c.replace).toContain('production --replace');
    expect(c.test).toHaveLength(2);
  });
});
