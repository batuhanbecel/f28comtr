'use client';

import { Field } from './Field';

/**
 * Istanbul wall-clock input (`datetime-local`) ↔ UTC ISO. Istanbul has been
 * UTC+3 all year since 2016; the offset is still read from Intl so a future
 * change only needs a newer ICU.
 */
const PARTS = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Istanbul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function istanbulParts(t: number): Record<string, string> {
  return Object.fromEntries(PARTS.formatToParts(t).map((p) => [p.type, p.value]));
}

/** UTC ISO → 'YYYY-MM-DDTHH:mm' in Istanbul ('' for invalid input). Pure. */
export function isoToIstanbulInput(iso: string | null | undefined): string {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return '';
  const p = istanbulParts(t);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** 'YYYY-MM-DDTHH:mm' Istanbul wall time → UTC ISO ('' for invalid input). Pure. */
export function istanbulInputToIso(local: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!m) return '';
  const asUtc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  if (!Number.isFinite(asUtc)) return '';
  // Offset of Istanbul at (roughly) that instant, then correct once.
  const offsetAt = (t: number) => {
    const p = istanbulParts(t);
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - t;
  };
  let t = asUtc - offsetAt(asUtc);
  t = asUtc - offsetAt(t);
  return new Date(t).toISOString();
}

/** Date + time picker in Europe/Istanbul; value/onChange use UTC ISO strings ('' = empty). */
export function DateTimeField({
  label,
  value,
  onChange,
  min,
  hint,
  error,
  required,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (iso: string) => void;
  /** UTC ISO lower bound. */
  min?: string;
  hint?: string;
  error?: string;
  required?: boolean;
  disabled?: boolean;
}) {
  return (
    <Field label={label} hint={hint ?? 'Saat dilimi: İstanbul (UTC+3)'} error={error} required={required}>
      {({ inputId, describedBy }) => (
        <input
          id={inputId}
          type="datetime-local"
          className="a-input a-mono"
          value={isoToIstanbulInput(value)}
          min={min ? isoToIstanbulInput(min) : undefined}
          onChange={(e) => onChange(istanbulInputToIso(e.target.value))}
          aria-describedby={describedBy}
          aria-invalid={error ? true : undefined}
          required={required}
          disabled={disabled}
        />
      )}
    </Field>
  );
}
