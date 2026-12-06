/**
 * Redirect rules (`redirect` documents): pure validation and matching, shared
 * by proxy.ts (via lib/redirects.ts), the /admin module and the Studio schema.
 * No I/O, no Next.js imports — safe for the proxy bundle, the client and tests.
 *
 * Contract: `from` is a normalized site path ("/eski-sayfa"), `to` is a site
 * path (query/hash allowed) or an absolute http(s) URL, `permanent` defaults
 * to true (308) and `enabled` defaults to true. Matching is exact on the
 * normalized path, case-insensitive; the request query string is kept.
 */

export const REDIRECT_TYPE = 'redirect';
export const REDIRECT_FROM_MAX = 300;
export const REDIRECT_TO_MAX = 1000;
export const REDIRECT_NOTE_MAX = 200;
/** Upper bound the proxy loads; far more than a studio site needs. */
export const REDIRECT_LIMIT = 1000;

/** Sources that never redirect: the panel, Studio, API routes and Next internals. */
export const RESERVED_PREFIXES = ['/admin', '/studio', '/api', '/_next'] as const;

export interface RedirectRule {
  id: string;
  from: string;
  to: string;
  permanent: boolean;
  enabled: boolean;
}

export interface RedirectInput {
  from: string;
  to: string;
  permanent: boolean;
  enabled: boolean;
  note: string;
}

export interface RedirectFieldErrors {
  from?: string;
  to?: string;
  note?: string;
}

export interface RedirectMatch {
  location: string;
  status: 307 | 308;
}

// Whitespace, control characters and backslashes never belong in a path.
const BAD_CHARS = /[\s\u0000-\u001f\u007f\\<>"`{}|^]/;
const EXTENSION = /\.[a-z0-9]{1,8}$/i;

function isReserved(path: string): boolean {
  const lower = path.toLowerCase();
  return RESERVED_PREFIXES.some((p) => lower === p || lower.startsWith(`${p}/`));
}

function safeDecode(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

/** Collapses repeated slashes and drops the trailing slash (except for "/"). */
function tidyPath(path: string): string {
  const collapsed = path.replace(/\/{2,}/g, '/');
  return collapsed.length > 1 ? collapsed.replace(/\/+$/, '') || '/' : collapsed;
}

/**
 * Turkish error for a `from` value, or null when it is a valid source path.
 * Use `normalizeRedirectFrom` to get the stored form.
 */
export function redirectFromError(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.trim() === '') return 'Kaynak adres gerekli.';
  const value = raw.trim();
  if (value.length > REDIRECT_FROM_MAX) return `Kaynak adres en fazla ${REDIRECT_FROM_MAX} karakter olabilir.`;
  if (!value.startsWith('/')) return 'Kaynak adres / ile başlamalı (ör. /eski-sayfa).';
  if (value.startsWith('//')) return 'Kaynak adres bir site yolu olmalı (ör. /eski-sayfa).';
  if (value.includes('?') || value.includes('#')) return 'Kaynak adreste ? veya # olamaz; sorgu dizesi olduğu gibi aktarılır.';
  const decoded = safeDecode(value);
  if (decoded === null) return 'Kaynak adreste geçersiz % kodlaması var.';
  if (BAD_CHARS.test(decoded)) return 'Kaynak adreste boşluk veya geçersiz karakter olamaz.';
  // The decoded form is what gets stored and re-validated later: an encoded
  // %25, %3F or %23 would decode to a value that no longer passes (or matches).
  if (/[%?#]/.test(decoded)) return 'Kaynak adreste %, ? veya # karakteri olamaz.';
  const path = tidyPath(decoded);
  if (path === '/') return 'Ana sayfa yönlendirilemez.';
  const segments = path.split('/').slice(1);
  if (segments.some((s) => s === '.' || s === '..')) return 'Kaynak adreste . veya .. bölümü olamaz.';
  if (isReserved(path)) return '/admin, /studio, /api ve /_next altındaki adresler yönlendirilemez.';
  if (EXTENSION.test(segments[segments.length - 1] ?? '')) return 'Dosya adresleri (uzantılı) yönlendirilemez.';
  return null;
}

/** The stored form of a valid `from`: decoded, single slashes, no trailing slash. Null when invalid. */
export function normalizeRedirectFrom(raw: unknown): string | null {
  if (redirectFromError(raw) !== null) return null;
  return tidyPath(safeDecode((raw as string).trim()) as string);
}

/** Lookup key of a normalized path: matching is case-insensitive. */
export function pathKey(path: string): string {
  return path.toLowerCase();
}

/**
 * Key for an incoming request path (`request.nextUrl.pathname`, percent-encoded),
 * or null when the path is never redirected (reserved, file, root, undecodable).
 */
export function requestPathKey(pathname: string): string | null {
  if (!isRedirectablePath(pathname)) return null;
  const from = normalizeRedirectFrom(pathname);
  return from === null ? null : pathKey(from);
}

/** Cheap pre-check for the proxy: page paths only (no /admin, /studio, /api, /_next, files or root). */
export function isRedirectablePath(pathname: string): boolean {
  if (!pathname.startsWith('/') || pathname === '/' || pathname.length > REDIRECT_FROM_MAX * 3) return false;
  if (isReserved(pathname)) return false;
  const last = pathname.replace(/\/+$/, '').split('/').pop() ?? '';
  return !EXTENSION.test(last);
}

export type RedirectTarget = { kind: 'path'; path: string } | { kind: 'url'; url: URL };

/** Parses `to`. Returns a Turkish error string when it is not a site path or an absolute http(s) URL. */
export function parseRedirectTarget(raw: unknown): RedirectTarget | string {
  if (typeof raw !== 'string' || raw.trim() === '') return 'Hedef adres gerekli.';
  const value = raw.trim();
  if (value.length > REDIRECT_TO_MAX) return `Hedef adres en fazla ${REDIRECT_TO_MAX} karakter olabilir.`;
  if (BAD_CHARS.test(value)) return 'Hedef adreste boşluk veya geçersiz karakter olamaz.';
  if (value.startsWith('/')) {
    if (value.startsWith('//')) return 'Hedef bir site yolu (/yeni-sayfa) ya da https:// ile başlayan tam adres olmalı.';
    const path = value.split(/[?#]/)[0];
    const decoded = safeDecode(path);
    if (decoded === null) return 'Hedef adreste geçersiz % kodlaması var.';
    // "%5C" etc. decode to characters the raw check refuses — the proxy strips a
    // trailing backslash, so "/a" → "/a%5C" would loop back to "/a".
    if (BAD_CHARS.test(decoded)) return 'Hedef adreste boşluk veya geçersiz karakter olamaz.';
    // Browsers resolve "." / ".." segments, so "/x/../eski" would land on a
    // different path than the chain/loop checks compare against.
    if (decoded.split('/').some((s) => s === '.' || s === '..')) return 'Hedef adreste . veya .. bölümü olamaz.';
    return { kind: 'path', path: tidyPath(path) };
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return 'Hedef bir site yolu (/yeni-sayfa) ya da https:// ile başlayan tam adres olmalı.';
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return 'Tam adres yalnızca http:// veya https:// olabilir.';
  if (!url.hostname) return 'Tam adreste alan adı eksik.';
  if (url.username || url.password) return 'Hedef adreste kullanıcı adı veya şifre olamaz.';
  return { kind: 'url', url };
}

export function redirectToError(raw: unknown): string | null {
  const t = parseRedirectTarget(raw);
  return typeof t === 'string' ? t : null;
}

/**
 * Site path a target lands on, as a lookup key — null when it leaves the site.
 * Absolute URLs on one of `siteHosts` count as site paths (loop detection).
 */
export function targetKey(to: string, siteHosts: readonly string[] = []): string | null {
  const t = parseRedirectTarget(to);
  if (typeof t === 'string') return null;
  if (t.kind === 'url') {
    if (!siteHosts.includes(t.url.hostname.toLowerCase())) return null;
    // Mirror the proxy, which strips a trailing backslash before matching.
    const decoded = (safeDecode(t.url.pathname) ?? t.url.pathname).replace(/\\+$/, '');
    return pathKey(tidyPath(decoded || '/'));
  }
  return pathKey(tidyPath(safeDecode(t.path) ?? t.path));
}

/** "www.f28.com.tr" → both the www and the bare host, lowercased. */
export function siteHostsFor(siteUrl: string): string[] {
  try {
    const host = new URL(siteUrl).hostname.toLowerCase();
    const bare = host.replace(/^www\./, '');
    return [...new Set([host, bare, `www.${bare}`])];
  } catch {
    return [];
  }
}

/** Whitelist + trim of client input. Returns a Turkish error for malformed payloads. */
export function sanitizeRedirectInput(input: unknown): RedirectInput | string {
  if (!input || typeof input !== 'object') return 'Geçersiz form.';
  const o = input as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const note = str(o.note);
  if (note.length > REDIRECT_NOTE_MAX) return `Not en fazla ${REDIRECT_NOTE_MAX} karakter olabilir.`;
  return {
    from: str(o.from),
    to: str(o.to),
    permanent: o.permanent !== false,
    enabled: o.enabled !== false,
    note,
  };
}

/** Field errors that need no other rules (format only) — used live in the form. */
export function redirectFormatErrors(input: Pick<RedirectInput, 'from' | 'to'>): RedirectFieldErrors {
  const errors: RedirectFieldErrors = {};
  const fromErr = redirectFromError(input.from);
  if (fromErr) errors.from = fromErr;
  const toErr = redirectToError(input.to);
  if (toErr) errors.to = toErr;
  return errors;
}

/**
 * Full validation of one rule against the others: format, unique source,
 * no self-redirect and — among enabled rules — no chains and no loops.
 * `candidate.id` is excluded from `others` (pass null for a new rule).
 */
export function checkRedirect(
  candidate: { id: string | null; from: string; to: string; enabled: boolean },
  others: readonly RedirectRule[],
  siteHosts: readonly string[] = [],
): RedirectFieldErrors {
  const errors = redirectFormatErrors(candidate);
  if (errors.from || errors.to) return errors;

  const from = normalizeRedirectFrom(candidate.from) as string;
  const fromKey = pathKey(from);
  const toKey = targetKey(candidate.to, siteHosts);
  const rest = others.filter((r) => r.id !== candidate.id);

  const duplicate = rest.find((r) => {
    const f = normalizeRedirectFrom(r.from);
    return f !== null && pathKey(f) === fromKey;
  });
  if (duplicate) {
    errors.from = `Bu kaynak için zaten bir yönlendirme var (${duplicate.from} → ${duplicate.to}).`;
    return errors;
  }
  if (toKey === fromKey) {
    errors.to = 'Hedef, kaynakla aynı adres olamaz.';
    return errors;
  }
  if (!candidate.enabled) return errors;

  const live = rest.filter((r) => r.enabled && normalizeRedirectFrom(r.from) !== null);
  if (toKey !== null) {
    const next = live.find((r) => pathKey(normalizeRedirectFrom(r.from) as string) === toKey);
    if (next) {
      errors.to =
        targetKey(next.to, siteHosts) === fromKey
          ? `Döngü oluşur: ${next.from} zaten ${next.to} adresine yönlendiriliyor.`
          : `Hedef de yönlendiriliyor (${next.from} → ${next.to}). Zincir yerine doğrudan son adrese yönlendirin.`;
    }
  }
  const previous = live.find((r) => targetKey(r.to, siteHosts) === fromKey);
  if (previous) {
    errors.from = `${previous.from} zaten bu adrese yönlendiriliyor; zincir oluşur. Önce o kuralın hedefini güncelleyin.`;
  }
  return errors;
}

export type RedirectProblem = 'invalid' | 'duplicate' | 'self' | 'loop' | 'chain';

export const REDIRECT_PROBLEM_LABELS: Record<RedirectProblem, string> = {
  invalid: 'Geçersiz adres — uygulanmıyor',
  duplicate: 'Aynı kaynak birden fazla — ilk kural uygulanıyor',
  self: 'Kendine yönlendiriyor — uygulanmıyor',
  loop: 'Döngü — uygulanmıyor',
  chain: 'Zincir — ziyaretçi birden çok kez yönlendirilir',
};

/**
 * Problems of the enabled rules as a whole (e.g. edited in Studio, which only
 * checks the format). Keyed by rule id; disabled rules are never flagged.
 */
export function findRedirectProblems(
  rules: readonly RedirectRule[],
  siteHosts: readonly string[] = [],
): Map<string, RedirectProblem> {
  const problems = new Map<string, RedirectProblem>();
  const byKey = new Map<string, RedirectRule>();
  for (const r of rules) {
    if (!r.enabled) continue;
    const from = normalizeRedirectFrom(r.from);
    if (from === null || redirectToError(r.to) !== null) {
      problems.set(r.id, 'invalid');
      continue;
    }
    const key = pathKey(from);
    if (targetKey(r.to, siteHosts) === key) {
      problems.set(r.id, 'self');
      continue;
    }
    if (byKey.has(key)) {
      problems.set(r.id, 'duplicate');
      continue;
    }
    byKey.set(key, r);
  }
  for (const [key, rule] of byKey) {
    // Walk the chain from this rule; a revisit means a cycle.
    const seen = new Set([key]);
    let next = targetKey(rule.to, siteHosts);
    let hops = 0;
    let loop = false;
    while (next !== null && byKey.has(next)) {
      if (seen.has(next)) {
        loop = true;
        break;
      }
      seen.add(next);
      next = targetKey((byKey.get(next) as RedirectRule).to, siteHosts);
      hops += 1;
    }
    if (loop) problems.set(rule.id, 'loop');
    else if (hops > 0) problems.set(rule.id, 'chain');
  }
  return problems;
}

export type RedirectMap = ReadonlyMap<string, RedirectRule>;

/**
 * Lookup table for the proxy: enabled, valid rules by source key. The first
 * rule wins on duplicates; self-redirects and rules inside a loop are dropped
 * so a bad edit can never trap visitors. Chains stay (each hop is one rule).
 */
export function buildRedirectMap(rules: readonly RedirectRule[], siteHosts: readonly string[] = []): RedirectMap {
  const problems = findRedirectProblems(rules, siteHosts);
  const map = new Map<string, RedirectRule>();
  for (const r of rules) {
    if (!r.enabled) continue;
    const p = problems.get(r.id);
    if (p === 'invalid' || p === 'self' || p === 'loop' || p === 'duplicate') continue;
    map.set(pathKey(normalizeRedirectFrom(r.from) as string), r);
  }
  return map;
}

/**
 * Where a request goes, or null to serve it normally. The request's query
 * parameters are kept (a parameter already in the target wins), the target's
 * hash is kept. `origin` is the request origin ("https://www.f28.com.tr").
 */
export function resolveRedirect(map: RedirectMap, pathname: string, search: string, origin: string): RedirectMatch | null {
  if (map.size === 0) return null;
  const key = requestPathKey(pathname);
  if (key === null) return null;
  const rule = map.get(key);
  if (!rule) return null;
  const target = parseRedirectTarget(rule.to);
  if (typeof target === 'string') return null;
  let url: URL;
  try {
    url = target.kind === 'url' ? new URL(target.url.href) : new URL(rule.to.trim(), origin);
  } catch {
    return null;
  }
  const incoming = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  for (const [k, v] of incoming) {
    if (!url.searchParams.has(k)) url.searchParams.append(k, v);
  }
  // Belt and braces: never answer a request with itself.
  const self = new URL(pathname + (search || ''), origin);
  if (url.origin === self.origin && pathKey(url.pathname) === pathKey(self.pathname) && url.search === self.search) return null;
  return { location: url.href, status: rule.permanent ? 308 : 307 };
}

/** Coerces a raw CDN/admin row into a rule; null when `from`/`to` are missing. */
export function toRedirectRule(raw: unknown): RedirectRule | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (typeof o._id !== 'string' || typeof o.from !== 'string' || typeof o.to !== 'string') return null;
  return { id: o._id, from: o.from, to: o.to, permanent: o.permanent !== false, enabled: o.enabled !== false };
}
