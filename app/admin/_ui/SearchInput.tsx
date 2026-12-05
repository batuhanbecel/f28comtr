'use client';

import { useEffect, useRef, useState } from 'react';

import { Icon } from './Icon';

/** Debounced (250 ms) search box; Esc clears immediately. Controlled by `value` from the URL. */
export function SearchInput({
  value,
  onChange,
  label = 'Ara',
  placeholder = 'Ara…',
  delay = 250,
}: {
  value: string;
  onChange: (q: string) => void;
  label?: string;
  placeholder?: string;
  delay?: number;
}) {
  const [text, setText] = useState(value);
  const [synced, setSynced] = useState(value);
  const timer = useRef<number | undefined>(undefined);
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  // Follow outside changes (back/forward, "clear search") without an effect loop.
  if (value !== synced) {
    setSynced(value);
    if (value !== text.trim()) setText(value);
  }

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const schedule = (next: string) => {
    setText(next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => onChangeRef.current(next.trim()), delay);
  };

  return (
    <div className="a-search">
      <Icon name="search" size={16} className="a-search__icon" />
      <input
        type="search"
        className="a-input a-search__input"
        aria-label={label}
        placeholder={placeholder}
        value={text}
        maxLength={120}
        onChange={(e) => schedule(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && text) {
            e.preventDefault();
            window.clearTimeout(timer.current);
            setText('');
            onChangeRef.current('');
          }
        }}
      />
    </div>
  );
}
