'use client';

import Link from 'next/link';
import { Fragment } from 'react';

export interface RowAction {
  label: string;
  /** Link target; otherwise `onSelect` runs. */
  href?: string;
  onSelect?: () => void;
  variant?: 'default' | 'danger';
  disabled?: boolean;
  /** Opens in a new tab with ↗ (e.g. "Görüntüle" on the public site). */
  external?: boolean;
}

/** WordPress-style inline row links ("Düzenle · Çöpe taşı · Görüntüle"): visible on hover/focus, always on touch. */
export function RowActions({ actions, label }: { actions: RowAction[]; label?: string }) {
  if (actions.length === 0) return null;
  return (
    <div className="a-rowactions" role="group" aria-label={label ? `${label} işlemleri` : 'Satır işlemleri'}>
      {actions.map((action, i) => {
        const cls = `a-rowactions__item ${action.variant === 'danger' ? 'is-danger' : ''}`;
        let node;
        if (action.href && !action.disabled) {
          node = action.external ? (
            <a className={cls} href={action.href} target="_blank" rel="noopener noreferrer">
              {action.label} <span aria-hidden="true">↗</span>
            </a>
          ) : (
            <Link className={cls} href={action.href}>
              {action.label}
            </Link>
          );
        } else {
          node = (
            <button type="button" className={cls} onClick={action.onSelect} disabled={action.disabled}>
              {action.label}
            </button>
          );
        }
        return (
          <Fragment key={`${action.label}-${i}`}>
            {i > 0 ? (
              <span className="a-rowactions__sep" aria-hidden="true">
                ·
              </span>
            ) : null}
            {node}
          </Fragment>
        );
      })}
    </div>
  );
}
