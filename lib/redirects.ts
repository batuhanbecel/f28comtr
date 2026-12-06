/**
 * Redirect rules for proxy.ts: enabled, published `redirect` documents from
 * the public Sanity CDN, cached in memory per server instance.
 *
 * - 60 s TTL; one fetch at a time (single-flight); 1.5 s hard timeout.
 * - Fail-open: any error means "no redirect" and the request is served as usual.
 *   The last good table keeps working through an outage; a failure is retried
 *   after 15 s, so a slow CDN never adds latency to every request.
 * - Expired tables up to 10 minutes old are served while a refresh runs in the
 *   background (kept alive with the proxy's `event.waitUntil`); older ones wait
 *   for the refresh (bounded by the timeout).
 *
 * No `server-only`, no @sanity/client and no sanity/env import: the proxy
 * bundle stays small and a missing env var never throws here.
 */

import { getSiteUrl } from './siteUrl';
import {
  buildRedirectMap,
  REDIRECT_LIMIT,
  REDIRECT_TYPE,
  resolveRedirect,
  siteHostsFor,
  toRedirectRule,
  type RedirectMap,
  type RedirectMatch,
  type RedirectRule,
} from './redirects.shared';

export const REDIRECT_TTL_MS = 60_000;
export const REDIRECT_RETRY_MS = 15_000;
export const REDIRECT_STALE_MAX_MS = 10 * 60_000;
export const REDIRECT_TIMEOUT_MS = 1_500;
const API_VERSION = '2025-01-01';

export const REDIRECT_QUERY = `*[_type == "${REDIRECT_TYPE}" && enabled != false && defined(from) && defined(to)] | order(_createdAt asc) [0...${REDIRECT_LIMIT}] {_id, from, to, permanent, enabled}`;

export type RuleFetcher = (signal: AbortSignal) => Promise<RedirectRule[]>;

interface CacheState {
  map: RedirectMap;
  /** When the table was loaded (or last failed, for the retry window). */
  at: number;
  /** Time until which the table is considered fresh. */
  freshUntil: number;
}

let cache: CacheState | null = null;
let inflight: Promise<RedirectMap> | null = null;

const EMPTY: RedirectMap = new Map();

/** Public CDN query URL, or null when the project is not configured (then nothing redirects). */
export function redirectQueryUrl(env: Record<string, string | undefined> = process.env): string | null {
  const projectId = env.NEXT_PUBLIC_SANITY_PROJECT_ID?.trim();
  const dataset = env.NEXT_PUBLIC_SANITY_DATASET?.trim();
  if (!projectId || !dataset || !/^[a-z0-9-]+$/i.test(projectId) || !/^[a-z0-9_-]+$/i.test(dataset)) return null;
  const params = new URLSearchParams({ query: REDIRECT_QUERY, perspective: 'published' });
  return `https://${projectId}.apicdn.sanity.io/v${API_VERSION}/data/query/${dataset}?${params.toString()}`;
}

/** Default fetcher: anonymous CDN read (published documents only). */
export const fetchRulesFromCdn: RuleFetcher = async (signal) => {
  const url = redirectQueryUrl();
  if (!url) return [];
  const res = await fetch(url, { signal, headers: { accept: 'application/json' }, cache: 'no-store' });
  if (!res.ok) throw new Error(`redirect rules: HTTP ${res.status}`);
  const body = (await res.json()) as { result?: unknown };
  if (!Array.isArray(body.result)) throw new Error('redirect rules: unexpected response');
  return body.result.map(toRedirectRule).filter((r): r is RedirectRule => r !== null);
};

async function load(fetcher: RuleFetcher, now: () => number, timeoutMs: number): Promise<RedirectMap> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error('redirect rules: timeout'));
      }, timeoutMs);
    });
    const rules = await Promise.race([fetcher(controller.signal), timeout]);
    const map = buildRedirectMap(rules, siteHostsFor(getSiteUrl()));
    const t = now();
    cache = { map, at: t, freshUntil: t + REDIRECT_TTL_MS };
    return map;
  } catch (err) {
    // Keep the last good table (or none) and retry after a short pause.
    const t = now();
    cache = { map: cache?.map ?? EMPTY, at: cache?.at ?? t, freshUntil: t + REDIRECT_RETRY_MS };
    console.warn('[redirects] rules unavailable, serving without new rules:', err instanceof Error ? err.message : 'unknown');
    return cache.map;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function refresh(fetcher: RuleFetcher, now: () => number, timeoutMs: number): Promise<RedirectMap> {
  inflight ??= load(fetcher, now, timeoutMs).finally(() => {
    inflight = null;
  });
  return inflight;
}

export interface RedirectLoaderOptions {
  fetcher?: RuleFetcher;
  now?: () => number;
  timeoutMs?: number;
  /**
   * Keeps a background refresh alive after the response is sent (proxy:
   * `event.waitUntil`); without it a serverless instance may freeze the fetch.
   */
  waitUntil?: (promise: Promise<unknown>) => void;
}

/** Current table. Never throws; an empty map means "serve normally". */
export async function getRedirectMap(opts: RedirectLoaderOptions = {}): Promise<RedirectMap> {
  const fetcher = opts.fetcher ?? fetchRulesFromCdn;
  const now = opts.now ?? Date.now;
  const timeoutMs = opts.timeoutMs ?? REDIRECT_TIMEOUT_MS;
  try {
    const t = now();
    if (cache && t < cache.freshUntil) return cache.map;
    if (cache && t - cache.at < REDIRECT_STALE_MAX_MS) {
      const stale = cache.map;
      const pending = refresh(fetcher, now, timeoutMs);
      try {
        opts.waitUntil?.(pending);
      } catch {
        // No request context to extend: the refresh still runs, best effort.
      }
      return stale;
    }
    return await refresh(fetcher, now, timeoutMs);
  } catch {
    return EMPTY;
  }
}

/**
 * The redirect for a page request, or null. Callers must only pass GET/HEAD
 * page requests; reserved paths and files are rejected again here.
 */
export async function findRedirect(
  pathname: string,
  search: string,
  origin: string,
  opts?: RedirectLoaderOptions,
): Promise<RedirectMatch | null> {
  try {
    const map = await getRedirectMap(opts);
    return resolveRedirect(map, pathname, search, origin);
  } catch {
    return null;
  }
}

/** Tests only: forget the cached table. */
export function resetRedirectCache(): void {
  cache = null;
  inflight = null;
}
