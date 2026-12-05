'use client';

import { useEffect, useRef, useState } from 'react';

import { slugifyTr } from '@/sanity/lib/slugify';

import { Field } from './Field';

type Check = 'idle' | 'checking' | 'free' | 'taken';

/**
 * Slug with Turkish-aware auto-generation. While the slug still equals the
 * auto value (or is empty) it follows `source`; once edited by hand it stays.
 * `checkAvailable` (a server action) runs debounced for uniqueness.
 */
export function SlugField({
  label = 'Slug',
  value,
  onChange,
  source,
  prefix,
  checkAvailable,
  required,
}: {
  label?: string;
  value: string;
  onChange: (v: string) => void;
  source: string;
  /** Shown before the slug, e.g. "/ai-powered/works/". */
  prefix?: string;
  checkAvailable?: (slug: string) => Promise<boolean>;
  required?: boolean;
}) {
  const [check, setCheck] = useState<Check>('idle');
  const lastAuto = useRef(slugifyTr(source).slice(0, 80));
  const lastSource = useRef(source);

  // Follow the source while the slug is untouched (only on edits, never on open).
  useEffect(() => {
    if (lastSource.current === source) return;
    lastSource.current = source;
    const auto = slugifyTr(source).slice(0, 80);
    if (value === '' || value === lastAuto.current) {
      if (auto !== value) onChange(auto);
    }
    lastAuto.current = auto;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source]);

  useEffect(() => {
    if (!checkAvailable || !value) return;
    let cancelled = false;
    const t = window.setTimeout(async () => {
      setCheck('checking');
      try {
        const free = await checkAvailable(value);
        if (!cancelled) setCheck(free ? 'free' : 'taken');
      } catch {
        if (!cancelled) setCheck('idle');
      }
    }, 450);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [value, checkAvailable]);

  const status =
    !value || check === 'idle' ? null : check === 'checking' ? 'Kontrol ediliyor…' : check === 'free' ? 'Adres boş' : null;

  return (
    <Field
      label={label}
      required={required}
      hint={prefix ? <span className="a-mono">{prefix}{value || '…'}</span> : undefined}
      error={check === 'taken' && value ? 'Bu slug başka bir kayıtta kullanılıyor — iki sayfa aynı adrese düşer.' : undefined}
      aside={status ? <span className={`a-count ${check === 'free' ? 'is-ok' : ''}`}>{status}</span> : undefined}
    >
      {({ inputId, describedBy }) => (
        <div className="a-inputgroup">
          <input
            id={inputId}
            className="a-input a-mono"
            value={value}
            spellCheck={false}
            autoCapitalize="off"
            aria-describedby={describedBy}
            aria-invalid={check === 'taken' ? true : undefined}
            onChange={(e) => {
              // Keep a trailing "-" while typing; slugifyTr would trim it.
              const raw = e.target.value.replace(/\s/g, '-');
              const slug = slugifyTr(raw).slice(0, 80);
              onChange(slug && raw.endsWith('-') ? `${slug}-` : slug);
            }}
            onBlur={() => onChange(slugifyTr(value).slice(0, 80))}
          />
          <button
            type="button"
            className="a-btn a-btn--ghost a-btn--sm"
            onClick={() => onChange(slugifyTr(source).slice(0, 80))}
            disabled={!source}
          >
            Üret
          </button>
        </div>
      )}
    </Field>
  );
}
