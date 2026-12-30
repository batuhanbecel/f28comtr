import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createPanelPreviewMarker,
  createPendingTwoFactorToken,
  createSessionToken,
  ownerFingerprint,
  PANEL_PREVIEW_TTL_SECONDS,
  PENDING_2FA_TTL_SECONDS,
  safeAdminNext,
  verifyPanelPreviewMarker,
  verifyPendingTwoFactorToken,
  verifySessionToken,
} from '@/lib/admin/session';

const USER_ID = 'admin.user.0f8fad5b-d9cb-469f-a165-70867728950e';
const NOW = Date.UTC(2026, 11, 5, 12, 0, 0);
const DAY = 24 * 3600 * 1000;

function b64url(s: string) {
  return Buffer.from(s).toString('base64url');
}
async function sign(body: string, secret: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ]);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body)));
  return Buffer.from(sig).toString('base64url');
}
const SECRET = 's'.repeat(40);

beforeEach(() => {
  vi.stubEnv('ADMIN_PASSWORD', 'owner-password-1234');
  vi.stubEnv('ADMIN_SESSION_SECRET', SECRET);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('session v2', () => {
  it('signs and verifies a user token', async () => {
    const { token, expires } = await createSessionToken({ sub: USER_ID, role: 'editor', tv: 3 }, NOW);
    expect(expires.getTime()).toBe(NOW + 30 * DAY);
    const payload = await verifySessionToken(token, NOW + 1000);
    expect(payload).toMatchObject({ v: 2, sub: USER_ID, role: 'editor', tv: 3 });
    expect(payload?.pw).toBeUndefined();
  });

  it('signs and verifies an owner token with fingerprint', async () => {
    const pw = await ownerFingerprint();
    expect(pw).toMatch(/^[A-Za-z0-9_-]{16}$/);
    const { token } = await createSessionToken({ sub: 'owner', role: 'owner', tv: 0, pw }, NOW);
    expect(await verifySessionToken(token, NOW)).toMatchObject({ sub: 'owner', role: 'owner', pw });
  });

  it('rejects a tampered body or signature', async () => {
    const { token } = await createSessionToken({ sub: USER_ID, role: 'author', tv: 0 }, NOW);
    const [body, sig] = token.split('.');
    const forged = b64url(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url').toString()), role: 'admin' }));
    expect(await verifySessionToken(`${forged}.${sig}`, NOW)).toBeNull();
    const flipped = sig.slice(0, -2) + (sig.endsWith('AA') ? 'BB' : 'AA');
    expect(await verifySessionToken(`${body}.${flipped}`, NOW)).toBeNull();
    expect(await verifySessionToken(`${body}`, NOW)).toBeNull();
    expect(await verifySessionToken('', NOW)).toBeNull();
    expect(await verifySessionToken(null, NOW)).toBeNull();
  });

  it('rejects tokens signed with another secret', async () => {
    const { token } = await createSessionToken({ sub: USER_ID, role: 'author', tv: 0 }, NOW);
    vi.stubEnv('ADMIN_SESSION_SECRET', 't'.repeat(40));
    expect(await verifySessionToken(token, NOW)).toBeNull();
  });

  it('the owner session lasts 12 h, and a longer one is refused', async () => {
    const pw = await ownerFingerprint();
    const { token, expires } = await createSessionToken({ sub: 'owner', role: 'owner', tv: 0, pw }, NOW);
    expect(expires.getTime()).toBe(NOW + 12 * 3600 * 1000);
    expect(await verifySessionToken(token, NOW + 12 * 3600 * 1000)).toBeNull();
    const iat = Math.floor(NOW / 1000);
    const body = b64url(JSON.stringify({ v: 2, sub: 'owner', role: 'owner', tv: 0, pw, iat, exp: iat + 13 * 3600 }));
    expect(await verifySessionToken(`${body}.${await sign(body, SECRET)}`, NOW)).toBeNull();
  });

  it('expires after 30 days and tolerates only 60 s of future skew', async () => {
    const { token } = await createSessionToken({ sub: USER_ID, role: 'author', tv: 0 }, NOW);
    expect(await verifySessionToken(token, NOW + 30 * DAY - 1000)).not.toBeNull();
    expect(await verifySessionToken(token, NOW + 30 * DAY)).toBeNull();
    expect(await verifySessionToken(token, NOW - 30 * 1000)).not.toBeNull();
    expect(await verifySessionToken(token, NOW - 120 * 1000)).toBeNull();
  });

  it('rejects a TTL longer than 12 h even when signed', async () => {
    const iat = Math.floor(NOW / 1000);
    const body = b64url(JSON.stringify({ v: 2, sub: USER_ID, role: 'admin', tv: 0, iat, exp: iat + 31 * 86400 }));
    expect(await verifySessionToken(`${body}.${await sign(body, SECRET)}`, NOW)).toBeNull();
  });

  it('rejects v1 cookies', async () => {
    const iat = Math.floor(NOW / 1000);
    const body = b64url(JSON.stringify({ iat, exp: iat + 3600 }));
    expect(await verifySessionToken(`${body}.${await sign(body, SECRET)}`, NOW)).toBeNull();
  });

  it('rejects bad subjects and roles even when signed', async () => {
    const iat = Math.floor(NOW / 1000);
    const cases = [
      { v: 2, sub: 'admin.trash.x', role: 'admin', tv: 0 },
      { v: 2, sub: 'owner', role: 'admin', tv: 0 },
      { v: 2, sub: USER_ID, role: 'owner', tv: 0 },
      { v: 2, sub: USER_ID, role: 'superuser', tv: 0 },
      { v: 2, sub: USER_ID, role: 'editor', tv: -1 },
      { v: 2, sub: USER_ID, role: 'editor', tv: 1.5 },
      { v: 3, sub: USER_ID, role: 'editor', tv: 0 },
    ];
    for (const c of cases) {
      const body = b64url(JSON.stringify({ ...c, iat, exp: iat + 3600 }));
      expect(await verifySessionToken(`${body}.${await sign(body, SECRET)}`, NOW)).toBeNull();
    }
  });

  it('refuses to create tokens for invalid subjects', async () => {
    await expect(createSessionToken({ sub: 'admin.user.x', role: 'editor', tv: 0 }, NOW)).rejects.toThrow();
    await expect(createSessionToken({ sub: 'owner', role: 'editor', tv: 0 }, NOW)).rejects.toThrow();
    await expect(createSessionToken({ sub: USER_ID, role: 'owner', tv: 0 }, NOW)).rejects.toThrow();
  });

  it('changing ADMIN_PASSWORD changes the owner fingerprint (old owner tokens no longer match)', async () => {
    const before = await ownerFingerprint();
    const { token } = await createSessionToken({ sub: 'owner', role: 'owner', tv: 0, pw: before }, NOW);
    vi.stubEnv('ADMIN_PASSWORD', 'a-new-owner-password');
    const after = await ownerFingerprint();
    expect(after).not.toBe(before);
    // Signature still verifies (same secret); getAdminUser compares pw with the new fingerprint.
    expect((await verifySessionToken(token, NOW))?.pw).toBe(before);
  });

  it('fails closed without configuration', async () => {
    const { token } = await createSessionToken({ sub: USER_ID, role: 'editor', tv: 0 }, NOW);
    vi.stubEnv('ADMIN_SESSION_SECRET', 'short');
    expect(await verifySessionToken(token, NOW)).toBeNull();
    await expect(createSessionToken({ sub: USER_ID, role: 'editor', tv: 0 }, NOW)).rejects.toThrow();
    await expect(ownerFingerprint()).rejects.toThrow();
    vi.stubEnv('ADMIN_SESSION_SECRET', SECRET);
    vi.stubEnv('ADMIN_PASSWORD', 'too-short');
    expect(await verifySessionToken(token, NOW)).toBeNull();
  });
});

describe('safeAdminNext', () => {
  it('keeps same-site admin paths only', () => {
    expect(safeAdminNext('/admin/users?x=1')).toBe('/admin/users?x=1');
    expect(safeAdminNext('/transfer')).toBe('/transfer');
    expect(safeAdminNext('/transfer/x')).toBe('/admin');
    expect(safeAdminNext('//evil.com/admin')).toBe('/admin');
    expect(safeAdminNext('/admin/login')).toBe('/admin');
    expect(safeAdminNext('https://evil.com')).toBe('/admin');
    expect(safeAdminNext('/\\evil')).toBe('/admin');
  });
});

describe('pending two-factor token', () => {
  it('round-trips and sanitizes next', async () => {
    const { token, expires } = await createPendingTwoFactorToken({ sub: USER_ID, role: 'editor', tv: 1, next: '//evil.example' }, NOW);
    expect(expires.getTime()).toBe(NOW + PENDING_2FA_TTL_SECONDS * 1000);
    expect(await verifyPendingTwoFactorToken(token, NOW)).toMatchObject({ v: 1, k: '2fa', sub: USER_ID, role: 'editor', tv: 1, next: '/admin' });
  });

  it('carries the owner fingerprint for the owner', async () => {
    const pw = await ownerFingerprint();
    const { token } = await createPendingTwoFactorToken({ sub: 'owner', role: 'owner', tv: 0, pw, next: '/admin' }, NOW);
    expect(await verifyPendingTwoFactorToken(token, NOW)).toMatchObject({ sub: 'owner', pw });
  });

  it('is never accepted as a session, and a session is never accepted as pending', async () => {
    const pending = await createPendingTwoFactorToken({ sub: USER_ID, role: 'admin', tv: 0, next: '/admin' }, NOW);
    expect(await verifySessionToken(pending.token, NOW)).toBeNull();
    const session = await createSessionToken({ sub: USER_ID, role: 'admin', tv: 0 }, NOW);
    expect(await verifyPendingTwoFactorToken(session.token, NOW)).toBeNull();
  });

  it('a body signed like a session (no domain prefix) does not verify', async () => {
    const body = b64url(JSON.stringify({ v: 1, k: '2fa', sub: USER_ID, role: 'admin', tv: 0, next: '/admin', iat: NOW / 1000, exp: NOW / 1000 + 60 }));
    expect(await verifyPendingTwoFactorToken(`${body}.${await sign(body, SECRET)}`, NOW)).toBeNull();
  });

  it('expires after 5 minutes and rejects a stretched lifetime', async () => {
    const { token } = await createPendingTwoFactorToken({ sub: USER_ID, role: 'editor', tv: 0, next: '/admin' }, NOW);
    expect(await verifyPendingTwoFactorToken(token, NOW + 299_000)).not.toBeNull();
    expect(await verifyPendingTwoFactorToken(token, NOW + 300_000)).toBeNull();
    const iat = NOW / 1000;
    const body = b64url(JSON.stringify({ v: 1, k: '2fa', sub: USER_ID, role: 'admin', tv: 0, next: '/admin', iat, exp: iat + 3600 }));
    expect(await verifyPendingTwoFactorToken(`${body}.${await sign(`2fa-pending.${body}`, SECRET)}`, NOW)).toBeNull();
  });

  it('rejects tampering and fails closed without configuration', async () => {
    const { token } = await createPendingTwoFactorToken({ sub: USER_ID, role: 'editor', tv: 0, next: '/admin' }, NOW);
    const [body, sig] = token.split('.');
    const forged = b64url(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url').toString()), role: 'admin' }));
    expect(await verifyPendingTwoFactorToken(`${forged}.${sig}`, NOW)).toBeNull();
    vi.stubEnv('ADMIN_SESSION_SECRET', 'short');
    expect(await verifyPendingTwoFactorToken(token, NOW)).toBeNull();
  });
});

describe('panel preview marker', () => {
  it('verifies only for the session it was issued with, while both are valid', async () => {
    const { token } = await createSessionToken({ sub: USER_ID, role: 'editor', tv: 3 }, NOW);
    const marker = await createPanelPreviewMarker(token, NOW);
    expect(marker).toMatch(/^\d+\.[A-Za-z0-9_-]{43}$/);
    expect(await verifyPanelPreviewMarker(marker, token, NOW + 1000)).toBe(true);

    // Another login (new session cookie), no session, or a tampered marker.
    const other = (await createSessionToken({ sub: USER_ID, role: 'editor', tv: 3 }, NOW + 5000)).token;
    expect(await verifyPanelPreviewMarker(marker, other, NOW + 6000)).toBe(false);
    expect(await verifyPanelPreviewMarker(marker, undefined, NOW)).toBe(false);
    expect(await verifyPanelPreviewMarker(`${Number(marker!.split('.')[0]) + 60}.${marker!.split('.')[1]}`, token, NOW)).toBe(false);
    expect(await verifyPanelPreviewMarker('garbage', token, NOW)).toBe(false);
  });

  it('expires on its own, and with the session', async () => {
    const { token } = await createSessionToken({ sub: USER_ID, role: 'editor', tv: 3 }, NOW);
    const marker = await createPanelPreviewMarker(token, NOW);
    expect(await verifyPanelPreviewMarker(marker, token, NOW + PANEL_PREVIEW_TTL_SECONDS * 1000 + 1)).toBe(false);
    const late = await createPanelPreviewMarker(token, NOW + 30 * DAY - 1800_000);
    expect(await verifyPanelPreviewMarker(late, token, NOW + 30 * DAY + 1)).toBe(false);
  });

  it('owner: a changed ADMIN_PASSWORD ends it; a changed secret too', async () => {
    const { token } = await createSessionToken({ sub: 'owner', role: 'owner', tv: 0, pw: await ownerFingerprint() }, NOW);
    const marker = await createPanelPreviewMarker(token, NOW);
    expect(await verifyPanelPreviewMarker(marker, token, NOW)).toBe(true);
    vi.stubEnv('ADMIN_PASSWORD', 'another-owner-password');
    expect(await verifyPanelPreviewMarker(marker, token, NOW)).toBe(false);
    vi.stubEnv('ADMIN_PASSWORD', 'owner-password-1234');
    vi.stubEnv('ADMIN_SESSION_SECRET', 't'.repeat(40));
    expect(await verifyPanelPreviewMarker(marker, token, NOW)).toBe(false);
  });
});
