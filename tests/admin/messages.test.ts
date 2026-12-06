// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const storeContactMessage = vi.fn();
const markEmailResult = vi.fn(async (...args: unknown[]) => void args);
vi.mock('@/lib/admin/messages', () => ({
  storeContactMessage: (...a: unknown[]) => storeContactMessage(...a),
  markEmailResult: (...a: unknown[]) => markEmailResult(...a),
}));
const sendContactEmail = vi.fn();
vi.mock('@/lib/contactMail', () => ({ sendContactEmail: (...a: unknown[]) => sendContactEmail(...a) }));
const checkRateLimit = vi.fn();
vi.mock('@/lib/rateLimit', () => ({
  checkRateLimit: (...a: unknown[]) => checkRateLimit(...a),
  getClientIp: () => '1.2.3.4',
}));
vi.mock('next/server', async (orig) => ({
  ...(await orig<typeof import('next/server')>()),
  after: (fn: () => unknown) => void fn(),
}));

import { makeClient } from './sanityMock';

const sanity = makeClient();
vi.mock('@/lib/admin/client', () => ({ adminClient: () => sanity.client, hasWriteToken: () => true }));
const logActivity = vi.fn();
vi.mock('@/lib/admin/activity', () => ({ logActivity: (...a: unknown[]) => logActivity(...a) }));
vi.mock('@/lib/admin/auth', async () => {
  const { can } = await import('@/lib/admin/permissions');
  return {
    assertCan: (u: { role: never }, cap: never) => {
      if (!can(u.role, cap)) throw new Error('Bu işlem için yetkiniz yok.');
    },
  };
});

import { POST } from '@/app/api/contact/route';
import {
  csvCell,
  KVKK_MAX,
  MESSAGE_EXPORT_MAX,
  exportFileName,
  makeSnippet,
  maskEmail,
  messagesToCsv,
  normalizeEmail,
  replyHref,
} from '@/lib/admin/messages.shared';

// The route tests above mock '@/lib/admin/messages'; the real module is loaded explicitly.
const real = await vi.importActual<typeof import('@/lib/admin/messages')>('@/lib/admin/messages');

const req = (body: Record<string, unknown>) =>
  new Request('http://localhost/api/contact', { method: 'POST', body: JSON.stringify(body), headers: { 'user-agent': 'ua' } });
const valid = { name: 'Ada', email: 'ada@example.com', subject: 'Merhaba', message: 'Selam' };

beforeEach(() => {
  storeContactMessage.mockReset();
  markEmailResult.mockClear();
  sendContactEmail.mockReset();
  checkRateLimit.mockReset();
  checkRateLimit.mockReturnValue({ success: true, limit: 5, reset: Date.now() + 1000 });
  vi.spyOn(console, 'error').mockImplementation((...a) => {
    process.stdout.write(`${a.join(' ')}\n`);
  });
});

describe('POST /api/contact', () => {
  it('is ok when the store succeeds and the email fails', async () => {
    storeContactMessage.mockResolvedValue('admin.msg.1');
    sendContactEmail.mockRejectedValue(new Error('smtp down'));
    const res = await POST(req(valid));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(markEmailResult).toHaveBeenCalledWith('admin.msg.1', false, 'smtp down');
  });

  it('is ok when only the email works (no token)', async () => {
    storeContactMessage.mockResolvedValue(null);
    sendContactEmail.mockResolvedValue(undefined);
    const res = await POST(req(valid));
    expect(await res.json()).toEqual({ ok: true });
    expect(markEmailResult).not.toHaveBeenCalled();
  });

  it('returns 500 send_failed when both fail', async () => {
    storeContactMessage.mockRejectedValue(new Error('sanity'));
    sendContactEmail.mockRejectedValue(new Error('smtp'));
    const res = await POST(req(valid));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'send_failed' });
  });

  it('honeypot: ok, nothing stored or sent', async () => {
    const res = await POST(req({ ...valid, website: 'spam.example' }));
    expect(await res.json()).toEqual({ ok: true });
    expect(storeContactMessage).not.toHaveBeenCalled();
    expect(sendContactEmail).not.toHaveBeenCalled();
  });

  it('rate limit: 429 before anything else', async () => {
    checkRateLimit.mockReturnValue({ success: false, limit: 5, reset: Date.now() + 5000 });
    const res = await POST(req(valid));
    expect(res.status).toBe(429);
    expect(storeContactMessage).not.toHaveBeenCalled();
  });

  it('validation errors are unchanged', async () => {
    expect((await POST(req({ ...valid, email: 'nope' }))).status).toBe(400);
    expect((await POST(req({ ...valid, name: '' }))).status).toBe(400);
    expect(storeContactMessage).not.toHaveBeenCalled();
  });
});

describe('message helpers', () => {
  it('snippets are cut at 120 characters', () => {
    expect(makeSnippet('a'.repeat(300)).length).toBe(120);
    expect(makeSnippet('a\n\n b')).toBe('a b');
  });
  it('builds an encoded mailto reply', () => {
    const href = replyHref('ada@example.com', 'Merhaba & selam');
    expect(href).toBe('mailto:ada@example.com?subject=Re%3A%20Merhaba%20%26%20selam');
  });
});

describe('reply link', () => {
  it('keeps an existing Re: and flattens line breaks', () => {
    expect(replyHref('a@b.co', 're: Teklif')).toBe('mailto:a@b.co?subject=re%3A%20Teklif');
    expect(replyHref('a@b.co', 'Satır\r\nikinci')).toBe('mailto:a@b.co?subject=Re%3A%20Sat%C4%B1r%20ikinci');
  });
  it('encodes characters that would add headers', () => {
    expect(replyHref('a@b.co?cc=x@y.z', 'x')).toContain('mailto:a@b.co%3Fcc%3Dx@y.z?subject=');
  });
});

describe('CSV export', () => {
  it('quotes every cell and doubles inner quotes', () => {
    expect(csvCell('a "b" c')).toBe('"a ""b"" c"');
    expect(csvCell('x;y\nz')).toBe('"x;y\nz"');
    expect(csvCell(undefined)).toBe('""');
  });
  it('defuses spreadsheet formulas', () => {
    for (const v of ['=HYPERLINK("http://x")', '+1', '-2+3', '@SUM(A1)', '\tcmd', '\rx']) {
      expect(csvCell(v).startsWith(`"'`)).toBe(true);
    }
    expect(csvCell('merhaba = selam')).toBe('"merhaba = selam"');
  });
  it('writes a BOM, a header and CRLF rows', () => {
    const csv = messagesToCsv([
      { id: 'admin.msg.1', name: 'Ada', email: 'ada@example.com', subject: '=cmd', message: 'Selam', status: 'unread', receivedAt: '2026-12-05T10:00:00Z', lang: 'tr' },
    ]);
    expect(csv.startsWith('\uFEFF"Tarih";"Ad";"E-posta"')).toBe(true);
    const lines = csv.slice(1).split('\r\n');
    expect(lines).toHaveLength(3);
    expect(lines[1]).toBe('"2026-12-05T10:00:00Z";"Ada";"ada@example.com";"\'=cmd";"Selam";"Okunmamış";"tr"');
  });
  it('stamps file names with the Istanbul date', () => {
    expect(exportFileName('mesajlar', 'csv', new Date('2026-12-05T22:30:00Z'))).toBe('mesajlar-2026-12-06.csv');
  });
});

describe('KVKK helpers', () => {
  it('normalizes and validates addresses', () => {
    expect(normalizeEmail('  Ada@Example.COM ')).toBe('ada@example.com');
    for (const bad of ['', 'ada', 'ada@', 'a b@c.d', 42, null]) expect(normalizeEmail(bad)).toBeNull();
  });
  it('masks addresses for the activity log', () => {
    expect(maskEmail('ada@example.com')).toBe('a***@example.com');
    expect(maskEmail('nope')).toBe('***');
  });
});

const admin = { id: 'a', name: 'Yönetici', email: 'a@x.co', role: 'admin', isOwner: false, mustChangePassword: false } as never;
const editor = { id: 'e', name: 'Editör', email: 'e@x.co', role: 'editor', isOwner: false, mustChangePassword: false } as never;

describe('message exports and KVKK requests (mocked client)', () => {
  beforeEach(() => {
    sanity.client.fetch.mockReset();
    sanity.transactions.length = 0;
    logActivity.mockClear();
  });

  it('CSV export needs messages.export and uses the list filter', async () => {
    await expect(real.exportMessagesCsv({ status: 'inbox' }, editor)).rejects.toThrow('yetkiniz yok');
    sanity.client.fetch.mockResolvedValueOnce([
      { _id: 'admin.msg.1', name: 'Ada', email: 'ada@example.com', subject: 'S', message: 'M', status: 'read', receivedAt: '2026-12-01T00:00:00Z' },
    ]);
    const r = await real.exportMessagesCsv({ status: 'archived', q: 'ada' }, admin);
    expect(r.count).toBe(1);
    expect(r.truncated).toBe(false);
    const [query, params] = sanity.client.fetch.mock.calls[0];
    expect(query).toContain('status in $statuses');
    expect(params).toMatchObject({ statuses: ['archived'], search: 'ada*' });
    expect(logActivity).toHaveBeenCalledWith(admin, expect.objectContaining({ action: 'message_export', label: '1 mesaj' }));
  });

  it('finding by e-mail rejects invalid addresses and lower-cases the match', async () => {
    await expect(real.findMessagesByEmail('nope', admin)).rejects.toThrow('Geçerli bir e-posta');
    sanity.client.fetch.mockResolvedValueOnce([]);
    await real.findMessagesByEmail(' Ada@Example.com ', admin);
    expect(sanity.client.fetch.mock.calls[0][0]).toContain('lower(email) == $email');
    expect(sanity.client.fetch.mock.calls[0][1]).toMatchObject({ email: 'ada@example.com' });
  });

  it('the JSON export logs a masked address only', async () => {
    sanity.client.fetch.mockResolvedValueOnce([{ _id: 'admin.msg.1', name: 'Ada', email: 'ada@example.com', subject: 'S', message: 'M', status: 'read', receivedAt: 'x', userAgent: 'UA' }]);
    const r = await real.exportMessagesByEmail('ada@example.com', admin);
    const parsed = JSON.parse(r.json);
    expect(parsed.count).toBe(1);
    expect(parsed.messages[0]).toMatchObject({ id: 'admin.msg.1', userAgent: 'UA' });
    const entry = logActivity.mock.calls[0][1];
    expect(entry.label).toBe('a***@example.com');
    expect(JSON.stringify(entry)).not.toContain('ada@example.com');
  });

  it('deleting by e-mail needs messages.delete and the confirmed count', async () => {
    await expect(real.deleteMessagesByEmail('ada@example.com', 2, editor)).rejects.toThrow('yetkiniz yok');
    sanity.client.fetch.mockResolvedValueOnce(['admin.msg.1', 'admin.msg.2', 'admin.msg.3']);
    await expect(real.deleteMessagesByEmail('ada@example.com', 2, admin)).rejects.toThrow('Mesaj sayısı değişti');
    expect(sanity.transactions).toHaveLength(0);

    sanity.client.fetch.mockResolvedValueOnce(['admin.msg.1', 'admin.msg.2']);
    expect(await real.deleteMessagesByEmail('ada@example.com', 2, admin)).toBe(2);
    expect(sanity.transactions[0].ops).toEqual([
      ['delete', 'admin.msg.1'],
      ['delete', 'admin.msg.2'],
    ]);
    expect(logActivity).toHaveBeenCalledWith(admin, expect.objectContaining({ action: 'message_delete', label: 'a***@example.com' }));
  });

  it('the JSON export is not cut at the KVKK list size', async () => {
    sanity.client.fetch.mockResolvedValueOnce([]);
    await real.exportMessagesByEmail('ada@example.com', admin);
    expect(sanity.client.fetch.mock.calls[0][1]).toMatchObject({ max: MESSAGE_EXPORT_MAX });
  });

  it('above KVKK_MAX messages, deletes the listed (newest) ones and leaves the rest for another round', async () => {
    const ids = Array.from({ length: KVKK_MAX + 1 }, (_, i) => `admin.msg.${i}`);
    sanity.client.fetch.mockResolvedValueOnce(ids);
    expect(await real.deleteMessagesByEmail('ada@example.com', KVKK_MAX, admin)).toBe(KVKK_MAX);
    expect(sanity.client.fetch.mock.calls[0][0]).toContain('order(receivedAt desc)');
    expect(sanity.transactions[0].ops).toHaveLength(KVKK_MAX);
    expect(sanity.transactions[0].ops).not.toContainEqual(['delete', `admin.msg.${KVKK_MAX}`]);
  });

  it('refuses ids outside the message namespace', async () => {
    sanity.client.fetch.mockResolvedValueOnce(['aiWork-1']);
    await expect(real.deleteMessagesByEmail('ada@example.com', 1, admin)).rejects.toThrow('Geçersiz belge kimliği');
    expect(sanity.transactions.every((t) => t.commit.mock.calls.length === 0)).toBe(true);
  });
});
