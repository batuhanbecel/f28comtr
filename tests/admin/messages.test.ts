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

import { POST } from '@/app/api/contact/route';
import { makeSnippet, replyHref } from '@/lib/admin/messages.shared';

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
