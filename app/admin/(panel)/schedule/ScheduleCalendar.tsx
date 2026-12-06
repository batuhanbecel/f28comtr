import Link from 'next/link';

import { adminHrefFor, TYPE_LABELS } from '@/lib/admin/routes';
import {
  ACTION_LABELS,
  groupByIstanbulDay,
  isoToIstanbulLocal,
  istanbulMonth,
  istanbulTime,
  monthGrid,
  monthLabel,
  shiftMonth,
  STATUS_LABELS,
  WEEKDAY_LABELS,
  type ScheduleRow,
} from '@/lib/admin/schedule.shared';

const monthHref = (month: string) => `/admin/schedule?view=calendar&month=${month}`;

const DAY_LABEL = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', weekday: 'long', timeZone: 'UTC' });

/**
 * Month grid of planned publishes on the Istanbul calendar (server component:
 * plain links, so every item and the month arrows are reachable with Tab).
 * Cancelled plans are left out; failed ones are marked.
 */
export function ScheduleCalendar({ rows, month, now }: { rows: ScheduleRow[]; month: string; now: Date }) {
  const byDay = groupByIstanbulDay(rows);
  const weeks = monthGrid(month);
  const today = isoToIstanbulLocal(now.toISOString()).slice(0, 10);
  const label = monthLabel(month);
  const inMonth = [...byDay.entries()].filter(([key]) => key.startsWith(month)).reduce((n, [, list]) => n + list.length, 0);

  return (
    <section className="sch-cal" aria-labelledby="sch-cal-title">
      <div className="sch-cal__head">
        <h2 id="sch-cal-title" className="a-h2">
          {label}
        </h2>
        <p className="sch-cal__count a-muted">{inMonth === 0 ? 'Bu ay planlı işlem yok.' : `${inMonth} planlı işlem`}</p>
        <nav className="sch-cal__nav" aria-label="Ay seçimi">
          <Link className="a-btn a-btn--ghost" href={monthHref(shiftMonth(month, -1))} aria-label={`Önceki ay: ${monthLabel(shiftMonth(month, -1))}`}>
            ← Önceki
          </Link>
          {month !== istanbulMonth(now) ? (
            <Link className="a-btn a-btn--ghost" href={monthHref(istanbulMonth(now))}>
              Bu ay
            </Link>
          ) : null}
          <Link className="a-btn a-btn--ghost" href={monthHref(shiftMonth(month, 1))} aria-label={`Sonraki ay: ${monthLabel(shiftMonth(month, 1))}`}>
            Sonraki →
          </Link>
        </nav>
      </div>
      <table className="sch-cal__grid">
        <caption className="sch-cal__caption">{`${label} takvimi (İstanbul saati)`}</caption>
        <thead>
          <tr>
            {WEEKDAY_LABELS.map((d) => (
              <th key={d.short} scope="col">
                <abbr title={d.long}>{d.short}</abbr>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week) => (
            <tr key={week[0].key}>
              {week.map((day) => {
                const items = byDay.get(day.key) ?? [];
                const [y, m, d] = day.key.split('-').map(Number);
                const cls = ['sch-cal__day', !day.inMonth && 'is-outside', items.length === 0 && 'is-empty', day.key === today && 'is-today']
                  .filter(Boolean)
                  .join(' ');
                return (
                  <td key={day.key} className={cls} aria-current={day.key === today ? 'date' : undefined}>
                    <span className="sch-cal__num a-mono" aria-hidden="true">
                      {day.day}
                    </span>
                    <span className="sch-cal__date">{DAY_LABEL.format(Date.UTC(y, m - 1, d))}</span>
                    {items.length > 0 ? (
                      <ul className="sch-cal__items">
                        {items.map((r) => (
                          <li key={r.id} className={`sch-cal__item is-${r.status}`}>
                            <Link className="sch-cal__link" href={adminHrefFor(r.docType, r.docId)}>
                              <span className="a-mono">{istanbulTime(r.runAt)}</span> {ACTION_LABELS[r.action]}
                              <span className="sch-cal__label">{r.label || r.docId}</span>
                              <span className="sch-cal__meta">
                                {TYPE_LABELS[r.docType] ?? r.docType}
                                {r.status !== 'pending' ? ` · ${STATUS_LABELS[r.status]}` : ''}
                              </span>
                            </Link>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
