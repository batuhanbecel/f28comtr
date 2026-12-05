'use client';

import { useId, useState } from 'react';

export type Localized = { tr?: string; en?: string };

/** tr/en tabs over a `{ tr, en }` object. Missing language shows a dot on its tab. */
export function LocalizedField({
  label,
  value,
  onChange,
  multiline,
  rows = 3,
  hint,
  maxLength,
}: {
  label: string;
  value: Localized | null | undefined;
  onChange: (v: Localized) => void;
  multiline?: boolean;
  rows?: number;
  hint?: string;
  maxLength?: number;
}) {
  const id = useId();
  const [lang, setLang] = useState<'tr' | 'en'>('tr');
  const current = value?.[lang] ?? '';
  const set = (text: string) => onChange({ ...(value ?? {}), [lang]: text });
  const inputId = `${id}-${lang}`;
  return (
    <div className="a-field">
      <div className="a-field__row">
        <label className="a-label" htmlFor={inputId}>
          {label}
        </label>
        <div className="a-langtabs" role="tablist" aria-label={`${label} dili`}>
          {(['tr', 'en'] as const).map((l) => (
            <button
              key={l}
              type="button"
              role="tab"
              aria-selected={lang === l}
              aria-controls={`${id}-${l}`}
              className={`a-langtab ${lang === l ? 'is-on' : ''}`}
              onClick={() => setLang(l)}
            >
              {l.toUpperCase()}
              {!value?.[l]?.trim() ? <span className="a-langtab__missing" aria-label="boş" /> : null}
            </button>
          ))}
        </div>
      </div>
      {multiline ? (
        <textarea
          id={inputId}
          className="a-input a-textarea"
          rows={rows}
          value={current}
          maxLength={maxLength}
          lang={lang}
          onChange={(e) => set(e.target.value)}
        />
      ) : (
        <input
          id={inputId}
          className="a-input"
          value={current}
          maxLength={maxLength}
          lang={lang}
          onChange={(e) => set(e.target.value)}
        />
      )}
      {hint ? <p className="a-hint">{hint}</p> : null}
    </div>
  );
}
