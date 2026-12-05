'use client';

import type { ReactNode } from 'react';

import { randomKey } from '@/lib/admin/image';
import type { PageField } from '@/lib/admin/pageFields';
import type { AdminImage } from '@/lib/admin/types';

import { Button } from '../../_ui/Button';
import { NumberField, TextArea, TextField, UrlField } from '../../_ui/Field';
import { ImageGrid } from '../../_ui/ImageGrid';
import { LocalizedField, type Localized } from '../../_ui/LocalizedField';
import { TagInput } from '../../_ui/TagInput';

type Rec = Record<string, unknown>;
const asRec = (v: unknown): Rec => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Rec) : {});
const asList = (v: unknown): Rec[] => (Array.isArray(v) ? (v as Rec[]) : []);
const asStr = (v: unknown) => (typeof v === 'string' ? v : '');

/** Move item `from` to `to` in a copy of the list. */
function moved<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length) return list;
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

function ItemShell({
  label,
  index,
  count,
  onMove,
  onRemove,
  children,
}: {
  label: string;
  index: number;
  count: number;
  onMove: (to: number) => void;
  onRemove: () => void;
  children: ReactNode;
}) {
  const n = String(index + 1).padStart(2, '0');
  return (
    <div className="a-stack" style={{ borderTop: '1px solid var(--a-line)', paddingTop: '1rem' }}>
      <div className="a-field__row">
        <p className="a-label">
          <span className="a-mono a-faint">{n}</span> {label}
        </p>
        <span style={{ display: 'inline-flex', gap: '0.25rem' }}>
          <Button size="sm" variant="ghost" iconOnly icon="up" label={`${label} ${n} yukarı taşı`} disabled={index === 0} onClick={() => onMove(index - 1)} />
          <Button size="sm" variant="ghost" iconOnly icon="down" label={`${label} ${n} aşağı taşı`} disabled={index === count - 1} onClick={() => onMove(index + 1)} />
          <Button size="sm" variant="ghost" iconOnly icon="trash" label={`${label} ${n} sil`} onClick={onRemove} />
        </span>
      </div>
      {children}
    </div>
  );
}

/**
 * Renders any field of lib/admin/pageFields.ts (recursive for object and
 * repeater). `value` / `onChange` are the raw document-shaped value.
 */
export function PageFieldInput({
  field,
  value,
  onChange,
}: {
  field: PageField;
  value: unknown;
  onChange: (next: unknown) => void;
}) {
  const hint = field.description;
  switch (field.type) {
    case 'localizedString':
    case 'localizedText':
      return (
        <LocalizedField
          label={field.title}
          hint={hint}
          multiline={field.type === 'localizedText'}
          rows={4}
          value={value as Localized | null}
          onChange={onChange}
        />
      );
    case 'string':
      return <TextField label={field.title} hint={hint} value={asStr(value)} onChange={onChange} maxLength={500} />;
    case 'text':
      return <TextArea label={field.title} hint={hint} rows={4} value={asStr(value)} onChange={onChange} maxLength={5000} />;
    case 'url':
      return <UrlField label={field.title} hint={hint} value={asStr(value)} onChange={onChange} />;
    case 'number':
      return (
        <NumberField label={field.title} hint={hint} value={typeof value === 'number' ? value : null} onChange={onChange} />
      );
    case 'image':
      return (
        <ImageGrid
          label={field.title}
          hint={hint}
          max={1}
          value={value ? [value as AdminImage] : []}
          onChange={(next) => onChange(next[0] ?? null)}
        />
      );
    case 'images':
      return (
        <ImageGrid
          label={field.title}
          hint={hint}
          value={Array.isArray(value) ? (value as AdminImage[]) : []}
          onChange={onChange}
        />
      );
    case 'string[]':
      return (
        <TagInput label={field.title} hint={hint} value={Array.isArray(value) ? (value as string[]) : []} onChange={onChange} />
      );
    case 'localizedString[]': {
      const list = asList(value);
      const label = field.itemLabel ?? 'Madde';
      return (
        <div className="a-stack">
          <div>
            <p className="a-label">{field.title}</p>
            {hint ? <p className="a-hint">{hint}</p> : null}
          </div>
          {list.map((item, i) => (
            <ItemShell
              key={asStr(item._key) || i}
              label={label}
              index={i}
              count={list.length}
              onMove={(to) => onChange(moved(list, i, to))}
              onRemove={() => onChange(list.filter((_, j) => j !== i))}
            >
              <LocalizedField
                label={`${label} ${i + 1}`}
                value={item as Localized}
                onChange={(next) => onChange(list.map((x, j) => (j === i ? { ...x, ...next } : x)))}
              />
            </ItemShell>
          ))}
          <div>
            <Button size="sm" icon="plus" onClick={() => onChange([...list, { _type: 'localizedString', _key: randomKey() }])}>
              {label} ekle
            </Button>
          </div>
        </div>
      );
    }
    case 'object': {
      const obj = asRec(value);
      return (
        <fieldset className="a-fieldset a-stack">
          <legend className="a-label">{field.title}</legend>
          {hint ? <p className="a-hint">{hint}</p> : null}
          {(field.fields ?? []).map((f) => (
            <PageFieldInput key={f.name} field={f} value={obj[f.name]} onChange={(next) => onChange({ ...obj, [f.name]: next })} />
          ))}
        </fieldset>
      );
    }
    case 'repeater': {
      const list = asList(value);
      const label = field.itemLabel ?? 'Öğe';
      return (
        <div className="a-stack">
          <div>
            <p className="a-label">{field.title}</p>
            {hint ? <p className="a-hint">{hint}</p> : null}
          </div>
          {list.map((item, i) => (
            <ItemShell
              key={asStr(item._key) || i}
              label={label}
              index={i}
              count={list.length}
              onMove={(to) => onChange(moved(list, i, to))}
              onRemove={() => onChange(list.filter((_, j) => j !== i))}
            >
              {(field.fields ?? []).map((f) => (
                <PageFieldInput
                  key={f.name}
                  field={f}
                  value={item[f.name]}
                  onChange={(next) => onChange(list.map((x, j) => (j === i ? { ...x, [f.name]: next } : x)))}
                />
              ))}
            </ItemShell>
          ))}
          <div>
            <Button size="sm" icon="plus" onClick={() => onChange([...list, { _type: field.itemType, _key: randomKey() }])}>
              {label} ekle
            </Button>
          </div>
        </div>
      );
    }
  }
}
