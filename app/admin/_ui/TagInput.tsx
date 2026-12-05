'use client';

import { useState } from 'react';

import { Field } from './Field';
import { Icon } from './Icon';

/** Free-text tags: Enter or comma adds, Backspace on empty input removes the last. */
export function TagInput({
  label,
  value,
  onChange,
  hint,
  placeholder = 'Yazıp Enter’a basın',
  max = 60,
}: {
  label: string;
  value: string[];
  onChange: (v: string[]) => void;
  hint?: string;
  placeholder?: string;
  max?: number;
}) {
  const [draft, setDraft] = useState('');
  const add = (raw: string) => {
    const parts = raw
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean)
      .filter((p) => !value.some((v) => v.toLocaleLowerCase('tr') === p.toLocaleLowerCase('tr')));
    if (parts.length) onChange([...value, ...parts].slice(0, max));
    setDraft('');
  };
  return (
    <Field label={label} hint={hint}>
      {({ inputId, describedBy }) => (
        <div className="a-tags">
          <ul className="a-tags__list" aria-label={`${label} listesi`}>
            {value.map((tag, i) => (
              <li key={`${tag}-${i}`} className="a-tag">
                {tag}
                <button
                  type="button"
                  className="a-tag__x"
                  aria-label={`${tag} etiketini kaldır`}
                  onClick={() => onChange(value.filter((_, j) => j !== i))}
                >
                  <Icon name="close" size={14} />
                </button>
              </li>
            ))}
          </ul>
          <input
            id={inputId}
            className="a-tags__input"
            value={draft}
            placeholder={placeholder}
            aria-describedby={describedBy}
            onChange={(e) => {
              const v = e.target.value;
              if (v.includes(',')) add(v);
              else setDraft(v);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                add(draft);
              } else if (e.key === 'Backspace' && draft === '' && value.length) {
                onChange(value.slice(0, -1));
              }
            }}
            onBlur={() => draft && add(draft)}
          />
        </div>
      )}
    </Field>
  );
}
