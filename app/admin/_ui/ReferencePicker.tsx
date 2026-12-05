'use client';

import { useId, useMemo, useState } from 'react';

import { normalizeRoles, type ArtistRole } from '@/lib/artistRoles';
import type { ArtistOption } from '@/lib/admin/types';

import Image from '@/components/Image';
import { coverSizes } from '@/lib/imageSizes';
import { Icon } from './Icon';

const THUMB = [{ width: 32, height: 32, unit: 'px' as const }];

/**
 * Searchable multi-select of artists. `role` limits the list to artists
 * holding that role (lib/artistRoles); `max` caps the selection.
 */
export function ReferencePicker({
  label,
  hint,
  options,
  role,
  value,
  onChange,
  max,
}: {
  label: string;
  hint?: string;
  options: ArtistOption[];
  role?: ArtistRole;
  value: string[];
  onChange: (ids: string[]) => void;
  max?: number;
}) {
  const id = useId();
  const [query, setQuery] = useState('');
  const byId = useMemo(() => new Map(options.map((o) => [o._id, o])), [options]);
  const pool = useMemo(
    () => (role ? options.filter((o) => normalizeRoles(o.roles).includes(role)) : options),
    [options, role],
  );
  const q = query.trim().toLocaleLowerCase('tr');
  const matches = pool
    .filter((o) => !value.includes(o._id))
    .filter((o) => !q || o.fullName.toLocaleLowerCase('tr').includes(q))
    .slice(0, 8);
  const full = max !== undefined && value.length >= max;

  const add = (artistId: string) => {
    onChange(max === 1 ? [artistId] : [...value, artistId]);
    setQuery('');
  };

  return (
    <div className="a-field">
      <div className="a-field__row">
        <label className="a-label" htmlFor={`${id}-q`}>
          {label}
        </label>
        {max ? <span className="a-count a-mono">{value.length}/{max}</span> : null}
      </div>
      {value.length > 0 ? (
        <ul className="a-refs" aria-label={`Seçili: ${label}`}>
          {value.map((artistId) => {
            const a = byId.get(artistId);
            return (
              <li key={artistId} className="a-ref">
                <span className="a-ref__thumb">
                  {a?.thumb ? <Image src={a.thumb} alt="" fill sizes={coverSizes(a.thumb, THUMB)} className="a-cover" /> : null}
                </span>
                <span className="a-ref__name">{a?.fullName ?? 'Silinmiş sanatçı'}</span>
                <button
                  type="button"
                  className="a-tag__x"
                  aria-label={`${a?.fullName ?? 'Sanatçı'} kaldır`}
                  onClick={() => onChange(value.filter((v) => v !== artistId))}
                >
                  <Icon name="close" size={14} />
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      {!full || max === 1 ? (
        <div className="a-combo">
          <Icon name="search" size={16} className="a-combo__icon" />
          <input
            id={`${id}-q`}
            className="a-input a-combo__input"
            placeholder={pool.length ? `${pool.length} sanatçı içinde ara` : 'Bu role sahip sanatçı yok'}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-describedby={hint ? `${id}-hint` : undefined}
            aria-controls={`${id}-list`}
            disabled={pool.length === 0}
          />
        </div>
      ) : null}
      {(query || value.length === 0) && matches.length > 0 && (!full || max === 1) ? (
        <ul id={`${id}-list`} className="a-options" aria-label="Seçenekler">
          {matches.map((o) => (
            <li key={o._id}>
              <button type="button" className="a-option" onClick={() => add(o._id)}>
                <span className="a-ref__thumb">
                  {o.thumb ? <Image src={o.thumb} alt="" fill sizes={coverSizes(o.thumb, THUMB)} className="a-cover" /> : null}
                </span>
                {o.fullName}
                <Icon name="plus" size={16} className="a-option__plus" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {hint ? (
        <p id={`${id}-hint`} className="a-hint">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
