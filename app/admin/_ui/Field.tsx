'use client';

import { useId, type ReactNode } from 'react';

interface FieldShellProps {
  label: string;
  hint?: ReactNode;
  error?: string;
  required?: boolean;
  /** Right side of the label row, e.g. a character count. */
  aside?: ReactNode;
  children: (ids: { inputId: string; describedBy?: string }) => ReactNode;
}

/** Label + control + hint/error wiring. Use the typed fields below in most cases. */
export function Field({ label, hint, error, required, aside, children }: FieldShellProps) {
  const id = useId();
  const inputId = `${id}-input`;
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;
  return (
    <div className="a-field">
      <div className="a-field__row">
        <label className="a-label" htmlFor={inputId}>
          {label}
          {required ? <span className="a-req" aria-hidden="true"> *</span> : null}
        </label>
        {aside}
      </div>
      {children({ inputId, describedBy })}
      {hint ? (
        <p id={hintId} className="a-hint">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="a-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

interface BaseProps {
  label: string;
  hint?: ReactNode;
  error?: string;
  required?: boolean;
  placeholder?: string;
  disabled?: boolean;
}

export function TextField({
  value,
  onChange,
  maxLength,
  type = 'text',
  ...base
}: BaseProps & { value: string; onChange: (v: string) => void; maxLength?: number; type?: 'text' | 'url' | 'email' }) {
  return (
    <Field
      {...base}
      aside={maxLength ? <span className="a-count a-mono">{value.length}/{maxLength}</span> : undefined}
    >
      {({ inputId, describedBy }) => (
        <input
          id={inputId}
          type={type}
          className="a-input"
          value={value}
          maxLength={maxLength}
          placeholder={base.placeholder}
          disabled={base.disabled}
          required={base.required}
          aria-invalid={base.error ? true : undefined}
          aria-describedby={describedBy}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </Field>
  );
}

export function UrlField(props: BaseProps & { value: string; onChange: (v: string) => void }) {
  const invalid = props.value !== '' && !/^https?:\/\/\S+$/i.test(props.value);
  return (
    <TextField
      {...props}
      type="url"
      placeholder={props.placeholder ?? 'https://'}
      error={props.error ?? (invalid ? 'Adres https:// ile başlamalı.' : undefined)}
    />
  );
}

export function TextArea({
  value,
  onChange,
  rows = 4,
  maxLength,
  ...base
}: BaseProps & { value: string; onChange: (v: string) => void; rows?: number; maxLength?: number }) {
  return (
    <Field
      {...base}
      aside={maxLength ? <span className="a-count a-mono">{value.length}/{maxLength}</span> : undefined}
    >
      {({ inputId, describedBy }) => (
        <textarea
          id={inputId}
          className="a-input a-textarea"
          rows={rows}
          value={value}
          maxLength={maxLength}
          placeholder={base.placeholder}
          disabled={base.disabled}
          aria-invalid={base.error ? true : undefined}
          aria-describedby={describedBy}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </Field>
  );
}

export function NumberField({
  value,
  onChange,
  min,
  max,
  step = 1,
  ...base
}: BaseProps & { value: number | null; onChange: (v: number | null) => void; min?: number; max?: number; step?: number }) {
  return (
    <Field {...base}>
      {({ inputId, describedBy }) => (
        <input
          id={inputId}
          type="number"
          inputMode="numeric"
          className="a-input a-mono"
          value={value ?? ''}
          min={min}
          max={max}
          step={step}
          placeholder={base.placeholder}
          disabled={base.disabled}
          aria-invalid={base.error ? true : undefined}
          aria-describedby={describedBy}
          onChange={(e) => {
            const n = e.target.value === '' ? null : Number(e.target.value);
            onChange(n !== null && Number.isFinite(n) ? n : null);
          }}
        />
      )}
    </Field>
  );
}

export function SelectField<V extends string>({
  value,
  onChange,
  options,
  layout = 'select',
  ...base
}: BaseProps & {
  value: V;
  onChange: (v: V) => void;
  options: readonly { value: V; label: string }[];
  /** "segmented" renders a radio group (best for 2–4 options). */
  layout?: 'select' | 'segmented';
}) {
  if (layout === 'segmented') {
    return (
      <fieldset className="a-field a-fieldset">
        <legend className="a-label">{base.label}</legend>
        <div className="a-segmented" role="radiogroup">
          {options.map((o) => (
            <label key={o.value} className={`a-segmented__opt ${o.value === value ? 'is-on' : ''}`}>
              <input
                type="radio"
                name={base.label}
                value={o.value}
                checked={o.value === value}
                disabled={base.disabled}
                onChange={() => onChange(o.value)}
              />
              {o.label}
            </label>
          ))}
        </div>
        {base.hint ? <p className="a-hint">{base.hint}</p> : null}
      </fieldset>
    );
  }
  return (
    <Field {...base}>
      {({ inputId, describedBy }) => (
        <select
          id={inputId}
          className="a-input a-select"
          value={value}
          disabled={base.disabled}
          aria-describedby={describedBy}
          onChange={(e) => onChange(e.target.value as V)}
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}
