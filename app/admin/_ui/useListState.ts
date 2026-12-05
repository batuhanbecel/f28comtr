'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useMemo } from 'react';

/**
 * List filters in the URL (?q=&status=&page=): shareable, survive reloads,
 * back/forward works. Updates use router.replace without scrolling.
 */
export function useListState<S extends string = string>({
  pageSize = 50,
  defaultStatus = 'all' as S,
}: { pageSize?: number; defaultStatus?: S } = {}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  const q = params.get('q') ?? '';
  const status = (params.get('status') as S | null) ?? defaultStatus;
  const rawPage = Number(params.get('page') ?? '1');
  const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;

  const update = useCallback(
    (changes: Record<string, string | null>) => {
      const next = new URLSearchParams(params.toString());
      for (const [key, value] of Object.entries(changes)) {
        if (value === null || value === '') next.delete(key);
        else next.set(key, value);
      }
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [params, pathname, router],
  );

  const setQ = useCallback((value: string) => update({ q: value || null, page: null }), [update]);
  const setStatus = useCallback(
    (value: S) => update({ status: value === defaultStatus ? null : value, page: null }),
    [update, defaultStatus],
  );
  const setPage = useCallback((value: number) => update({ page: value > 1 ? String(value) : null }), [update]);
  /** Clear search, status and page in ONE navigation (two setters in a row would race on stale params). */
  const reset = useCallback(() => update({ q: null, status: null, page: null }), [update]);

  /** Slice `rows` to the current page (clamped). */
  const paginate = useCallback(
    <T>(rows: T[]) => {
      const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
      const current = Math.min(page, pageCount);
      return { pageRows: rows.slice((current - 1) * pageSize, current * pageSize), pageCount, page: current };
    },
    [page, pageSize],
  );

  return useMemo(
    () => ({ q, status, page, pageSize, setQ, setStatus, setPage, reset, paginate }),
    [q, status, page, pageSize, setQ, setStatus, setPage, reset, paginate],
  );
}
