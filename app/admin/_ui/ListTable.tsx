'use client';

import type { ReactNode } from 'react';

import { RowActions, type RowAction } from './RowActions';
import { Skeleton } from './Skeleton';

export interface ListColumn<T> {
  key: string;
  header: ReactNode;
  render: (row: T) => ReactNode;
  /** CSS width, e.g. '8rem' or '20%'. */
  width?: string;
  /** Numbers / dates in the mono font. */
  mono?: boolean;
}

export interface ListTableProps<T> {
  rows: T[];
  columns: ListColumn<T>[];
  getId: (row: T) => string;
  /** Row name for the checkbox's accessible label ("Seç: <name>"); falls back to the row number. */
  getLabel?: (row: T) => string;
  selectable?: boolean;
  selected?: ReadonlySet<string> | string[];
  onSelectedChange?: (ids: string[]) => void;
  /** Inline actions under the first column (WordPress-style). */
  rowActions?: (row: T) => RowAction[];
  /** Shown when there are no rows (default: 'Sonuç yok — aramayı temizleyin.'). */
  empty?: ReactNode;
  loading?: boolean;
  /** Accessible table name. */
  caption?: string;
}

/** Hairline list table: checkboxes (44px hit areas), row actions on hover/focus, mono columns. */
export function ListTable<T>({
  rows,
  columns,
  getId,
  getLabel,
  selectable = false,
  selected,
  onSelectedChange,
  rowActions,
  empty,
  loading = false,
  caption,
}: ListTableProps<T>) {
  const selectedSet = selected instanceof Set ? selected : new Set(selected ?? []);
  const ids = rows.map(getId);
  const allOn = ids.length > 0 && ids.every((id) => selectedSet.has(id));
  const someOn = !allOn && ids.some((id) => selectedSet.has(id));

  const toggleAll = () => {
    if (!onSelectedChange) return;
    if (allOn) onSelectedChange([...selectedSet].filter((id) => !ids.includes(id)));
    else onSelectedChange([...new Set([...selectedSet, ...ids])]);
  };
  const toggle = (id: string) => {
    if (!onSelectedChange) return;
    onSelectedChange(selectedSet.has(id) ? [...selectedSet].filter((x) => x !== id) : [...selectedSet, id]);
  };

  const colCount = columns.length + (selectable ? 1 : 0);

  return (
    <div className="a-table__wrap">
      <table className="a-table" aria-busy={loading || undefined}>
        {caption ? <caption className="a-sr">{caption}</caption> : null}
        <thead>
          <tr>
            {selectable ? (
              <th scope="col" className="a-table__check">
                <label className="a-check">
                  <input
                    type="checkbox"
                    checked={allOn}
                    ref={(el) => {
                      if (el) el.indeterminate = someOn;
                    }}
                    onChange={toggleAll}
                    disabled={ids.length === 0}
                    aria-label="Tümünü seç"
                  />
                </label>
              </th>
            ) : null}
            {columns.map((col) => (
              <th key={col.key} scope="col" style={col.width ? { width: col.width } : undefined}>
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {loading
            ? Array.from({ length: 5 }, (_, i) => (
                <tr key={`skel-${i}`} className="a-table__skel">
                  {Array.from({ length: colCount }, (__, j) => (
                    <td key={j}>
                      <Skeleton height={14} width={j === 0 && selectable ? 18 : '70%'} />
                    </td>
                  ))}
                </tr>
              ))
            : rows.map((row, rowIndex) => {
                const id = getId(row);
                const rowName = getLabel?.(row)?.trim();
                const on = selectedSet.has(id);
                const actions = rowActions?.(row) ?? [];
                return (
                  <tr key={id} className={on ? 'is-selected' : undefined}>
                    {selectable ? (
                      <td className="a-table__check">
                        <label className="a-check">
                          <input type="checkbox" checked={on} onChange={() => toggle(id)} aria-label={rowName ? `Seç: ${rowName}` : `${rowIndex + 1}. satırı seç`} />
                        </label>
                      </td>
                    ) : null}
                    {columns.map((col, i) => (
                      <td key={col.key} className={col.mono ? 'a-mono' : undefined}>
                        {col.render(row)}
                        {i === 0 && actions.length > 0 ? <RowActions actions={actions} /> : null}
                      </td>
                    ))}
                  </tr>
                );
              })}
          {!loading && rows.length === 0 ? (
            <tr>
              <td colSpan={colCount} className="a-table__empty">
                {empty ?? 'Sonuç yok — aramayı temizleyin.'}
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}
