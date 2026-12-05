'use client';

import Link from 'next/link';

export interface StatusTab<V extends string = string> {
  value: V;
  label: string;
  count?: number;
  href?: string;
}

/** Status filter row (Tümü · Yayında · Taslak · Planlı · Çöp) with mono counts and a hairline under the current one. */
export function StatusTabs<V extends string = string>({
  tabs,
  value,
  onChange,
  label = 'Duruma göre filtrele',
}: {
  tabs: StatusTab<V>[];
  value: V;
  onChange?: (value: V) => void;
  label?: string;
}) {
  return (
    <nav className="a-tabs" aria-label={label}>
      <ul className="a-tabs__list">
        {tabs.map((tab) => {
          const current = tab.value === value;
          const content = (
            <>
              <span>{tab.label}</span>
              {typeof tab.count === 'number' ? <span className="a-tabs__count a-mono">{tab.count}</span> : null}
            </>
          );
          return (
            <li key={tab.value}>
              {tab.href ? (
                <Link
                  href={tab.href}
                  className={`a-tabs__tab ${current ? 'is-current' : ''}`}
                  aria-current={current ? 'page' : undefined}
                  onClick={() => onChange?.(tab.value)}
                  scroll={false}
                >
                  {content}
                </Link>
              ) : (
                <button
                  type="button"
                  className={`a-tabs__tab ${current ? 'is-current' : ''}`}
                  aria-pressed={current}
                  onClick={() => onChange?.(tab.value)}
                >
                  {content}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Default WordPress-style status tabs; pass counts per status. */
export const STATUS_TAB_LABELS = {
  all: 'Tümü',
  published: 'Yayında',
  draft: 'Taslak',
  scheduled: 'Planlı',
  trash: 'Çöp',
} as const;
