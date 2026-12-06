import Link from 'next/link';

import type { ScheduleView } from '@/lib/admin/schedule.shared';

const VIEWS: { value: ScheduleView; label: string; href: (month: string) => string }[] = [
  { value: 'list', label: 'Liste', href: () => '/admin/schedule' },
  { value: 'calendar', label: 'Takvim', href: (month) => `/admin/schedule?view=calendar&month=${month}` },
];

/** Liste / Takvim switch (URL param `view`), hairline segmented links. */
export function ScheduleViewToggle({ view, month }: { view: ScheduleView; month: string }) {
  return (
    <nav className="sch-view" aria-label="Görünüm">
      {VIEWS.map((v) => (
        <Link key={v.value} className={`sch-view__opt${v.value === view ? ' is-on' : ''}`} href={v.href(month)} aria-current={v.value === view ? 'page' : undefined}>
          {v.label}
        </Link>
      ))}
    </nav>
  );
}
