'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

interface Option<T> {
  value: T;
  label: string;
}

const ROW = 44;
const PAD = 6;
const GAP = 6;

/**
 * Drop-down in the page's own style; the native list is drawn by the operating system.
 * Focus stays on the button (select-only combobox). The list is a popover, so no card clips it.
 */
export function Select<T extends string | number>({
  label,
  value,
  placeholder = '',
  options,
  onChange,
  icon,
  disabled = false,
}: {
  label: string;
  /** Null shows the placeholder: the list then works as a menu. */
  value: T | null;
  placeholder?: string;
  options: readonly Option<T>[];
  onChange: (value: T) => void;
  icon?: ReactNode;
  disabled?: boolean;
}) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const selected = options.findIndex((o) => o.value === value);
  const [active, setActive] = useState(0);
  const typed = useRef({ text: '', at: 0 });

  /** Under the button, or over it when there is no room. */
  const place = () => {
    const box = button.current?.getBoundingClientRect();
    const el = list.current;
    if (!box || !el) return;
    const wanted = options.length * ROW + PAD * 2 + 2;
    const below = window.innerHeight - box.bottom - GAP * 2;
    const above = box.top - GAP * 2;
    const up = below < wanted && above > below;
    el.style.left = `${box.left}px`;
    el.style.minWidth = `${box.width}px`;
    el.style.maxHeight = `${Math.max(ROW * 2, up ? above : below)}px`;
    el.style.top = up ? 'auto' : `${box.bottom + GAP}px`;
    el.style.bottom = up ? `${window.innerHeight - box.top + GAP}px` : 'auto';
  };

  const hide = () => list.current?.hidePopover();
  const pick = (index: number) => {
    hide();
    const option = options[index];
    if (option && option.value !== value) onChange(option.value);
  };

  // The list does not move with the page, so it closes when the page moves.
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e.target !== list.current) list.current?.hidePopover();
    };
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  useEffect(() => {
    if (open) list.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (disabled || e.ctrlKey || e.metaKey || e.altKey) return;
    const last = options.length - 1;
    if (!open) {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      list.current?.showPopover();
      return;
    }
    const moves: Record<string, number> = { ArrowDown: Math.min(active + 1, last), ArrowUp: Math.max(active - 1, 0), Home: 0, End: last };
    if (e.key in moves) {
      e.preventDefault();
      setActive(moves[e.key]);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      pick(active);
    } else if (e.key === 'Tab') {
      hide();
    } else if (e.key.length === 1) {
      const now = Date.now();
      typed.current = { text: (now - typed.current.at < 600 ? typed.current.text : '') + e.key.toLocaleLowerCase('tr-TR'), at: now };
      const hit = options.findIndex((o) => o.label.toLocaleLowerCase('tr-TR').startsWith(typed.current.text));
      if (hit >= 0) setActive(hit);
    }
  };

  return (
    <div className="tx-select">
      <button
        ref={button}
        type="button"
        role="combobox"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={id}
        aria-activedescendant={open ? `${id}-${active}` : undefined}
        aria-disabled={disabled || undefined}
        popoverTarget={disabled ? undefined : id}
        onKeyDown={onKeyDown}
      >
        {icon}
        <span>{options[selected]?.label ?? placeholder}</span>
        <svg className="tx-select__arrow" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <path d="m2 4 4 4 4-4" />
        </svg>
      </button>
      <ul
        ref={list}
        id={id}
        popover="auto"
        role="listbox"
        aria-label={label}
        className="tx-select__list"
        data-open={open || undefined}
        onBeforeToggle={(e) => {
          if (e.newState !== 'open') return;
          place();
          setActive(Math.max(selected, 0));
        }}
        onToggle={(e) => setOpen(e.newState === 'open')}
        // Keeps focus on the button.
        onMouseDown={(e) => e.preventDefault()}
      >
        {options.map((o, i) => (
          <li
            key={o.value}
            id={`${id}-${i}`}
            role="option"
            aria-selected={i === selected}
            data-active={i === active || undefined}
            onPointerMove={() => setActive(i)}
            onClick={() => pick(i)}
          >
            {o.label}
            {i === selected ? (
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <path d="m3 8.5 3.5 3.5L13 4.5" />
              </svg>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
