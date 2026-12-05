'use client';

/** Önceki / Sayfa N / M / Sonraki — 44px buttons, mono numbers. Hidden for a single page. */
export function Pagination({ page, pageCount, onPage }: { page: number; pageCount: number; onPage: (page: number) => void }) {
  if (pageCount <= 1) return null;
  const current = Math.min(Math.max(1, page), pageCount);
  return (
    <nav className="a-pager" aria-label="Sayfalar">
      <button type="button" className="a-pager__btn" onClick={() => onPage(current - 1)} disabled={current <= 1}>
        Önceki
      </button>
      <span className="a-pager__status" aria-live="polite">
        Sayfa <span className="a-mono">{current}</span> / <span className="a-mono">{pageCount}</span>
      </span>
      <button type="button" className="a-pager__btn" onClick={() => onPage(current + 1)} disabled={current >= pageCount}>
        Sonraki
      </button>
    </nav>
  );
}
