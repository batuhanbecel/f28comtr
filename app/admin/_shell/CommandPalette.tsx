'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useId, useMemo, useRef, useState } from 'react';

import type { Capability } from '@/lib/admin/permissions';
import type { SearchHit } from '@/lib/admin/types';

import { paletteSearch } from '../_lib/actions';
import { useAdminUser } from '../_ui/AdminUserContext';
import { Icon } from '../_ui/Icon';
import { useShortcut } from '../_ui/useShortcut';
import { visibleNav } from './nav';

interface Entry {
  key: string;
  label: string;
  sub?: string;
  group: string;
  href: string;
}

const ACTIONS: (Entry & { cap?: Capability })[] = [
  {
    key: 'new-ai',
    label: 'Yeni AI iş',
    sub: 'Boş bir AI çalışma aç',
    group: 'Eylemler',
    href: '/admin/ai-works/new',
    cap: 'content.create',
  },
  {
    key: 'new-artist',
    label: 'Yeni sanatçı',
    sub: 'Sanatçı profili oluştur',
    group: 'Eylemler',
    href: '/admin/artists/new',
    cap: 'content.create',
  },
  {
    key: 'new-production',
    label: 'Yeni prodüksiyon',
    sub: 'Prodüksiyon projesi oluştur',
    group: 'Eylemler',
    href: '/admin/production/new',
    cap: 'content.create',
  },
  {
    key: 'upload',
    label: 'Görsel yükle',
    sub: 'Ortam Kütüphanesi',
    group: 'Eylemler',
    href: '/admin/media',
    cap: 'media.upload',
  },
  { key: 'profile', label: 'Profil', sub: 'Hesap ve şifre', group: 'Eylemler', href: '/admin/profile' },
];

const fold = (s: string) => s.toLocaleLowerCase('tr');

/** Ctrl/Cmd+K palette: sections, actions and a server search over works, artists and projects. */
export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter();
  const id = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [active, setActive] = useState(0);
  const user = useAdminUser();
  const statics = useMemo<Entry[]>(
    () => [
      ...ACTIONS.filter((a) => !a.cap || user.can(a.cap)).map((a) => ({
        key: a.key,
        label: a.label,
        sub: a.sub,
        group: a.group,
        href: a.href,
      })),
      ...visibleNav(user.caps).map((n) => ({
        key: n.href,
        label: `${n.index} ${n.label}`,
        sub: n.hint,
        group: 'Bölümler',
        href: n.href,
      })),
    ],
    [user],
  );

  useShortcut('mod+k', () => onOpenChange(!open));

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      inputRef.current?.focus();
    } else if (!open && d.open) d.close();
  }, [open]);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    let cancelled = false;
    const t = window.setTimeout(async () => {
      setSearching(true);
      try {
        const res = await paletteSearch(q);
        if (!cancelled) setHits(res);
      } catch {
        if (!cancelled) setHits([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [query]);

  const entries = useMemo<Entry[]>(() => {
    const q = fold(query.trim());
    const shown = q ? statics.filter((e) => fold(`${e.label} ${e.sub ?? ''}`).includes(q)) : statics;
    const found =
      query.trim().length >= 2
        ? hits.map((h) => ({
            key: `${h.type}:${h.id}`,
            label: h.label,
            sub: h.sub ? `${h.type} · ${h.sub}` : h.type,
            group: 'İçerik',
            href: h.href,
          }))
        : [];
    return [...shown, ...found];
  }, [query, hits, statics]);

  const close = () => {
    onOpenChange(false);
    setQuery('');
    setHits([]);
    setActive(0);
  };
  const go = (entry: Entry | undefined) => {
    if (!entry) return;
    close();
    router.push(entry.href);
  };

  let lastGroup = '';
  return (
    <dialog
      ref={ref}
      className="a-palette"
      aria-label="Komut paleti"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="a-palette__search">
        <Icon name="search" />
        <input
          ref={inputRef}
          className="a-palette__input"
          role="combobox"
          aria-expanded="true"
          aria-controls={`${id}-list`}
          aria-activedescendant={entries[active] ? `${id}-${active}` : undefined}
          aria-label="Bölüm, eylem veya içerik ara"
          placeholder="Ara: bölüm, AI iş, sanatçı, proje…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, entries.length - 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              go(entries[active]);
            }
          }}
        />
        <kbd className="a-kbd">Esc</kbd>
      </div>
      <ul id={`${id}-list`} role="listbox" className="a-palette__list" aria-label="Sonuçlar">
        {entries.map((entry, i) => {
          const header = entry.group !== lastGroup ? entry.group : null;
          lastGroup = entry.group;
          return (
            <li key={entry.key} role="presentation">
              {header ? (
                <p className="a-palette__group" role="presentation">
                  {header}
                </p>
              ) : null}
              <div
                id={`${id}-${i}`}
                role="option"
                aria-selected={i === active}
                className={`a-palette__item ${i === active ? 'is-active' : ''}`}
                onMouseEnter={() => setActive(i)}
                onClick={() => go(entry)}
              >
                <span>{entry.label}</span>
                {entry.sub ? <span className="a-faint">{entry.sub}</span> : null}
              </div>
            </li>
          );
        })}
        {entries.length === 0 ? (
          <li className="a-palette__empty">{searching ? 'Aranıyor…' : 'Sonuç yok. Marka, sanatçı ya da proje adını deneyin.'}</li>
        ) : null}
      </ul>
    </dialog>
  );
}
