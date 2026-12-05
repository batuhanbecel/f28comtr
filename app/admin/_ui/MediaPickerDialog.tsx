'use client';

import { useEffect, useId, useRef, useState } from 'react';

import Image from '@/components/Image';
import { randomKey } from '@/lib/admin/image';
import type { MediaRow } from '@/lib/admin/media.shared';
import type { AdminImage } from '@/lib/admin/types';

import { pickerSearchAction } from '../(panel)/media/actions';
import '../(panel)/media/media.css';
import { Button } from './Button';
import { EmptyState } from './EmptyState';
import { ErrorState } from './ErrorState';
import { SearchInput } from './SearchInput';
import { Skeleton } from './Skeleton';

/** Callers check this before offering "Kütüphaneden seç". */
export const MEDIA_PICKER_READY = true;

export interface MediaPickerProps {
  open: boolean;
  max: number;
  onClose: () => void;
  onPick: (images: AdminImage[]) => void;
}

const PICK_SIZES = '(max-width: 767px) 33vw, 160px';

export function toAdminImage(row: Pick<MediaRow, 'id' | 'altText'>): AdminImage {
  return {
    _type: 'image',
    _key: randomKey(),
    asset: { _type: 'reference', _ref: row.id },
    alt: row.altText || undefined,
  };
}

/** Modal over the media library: search, multi-select up to `max`, returns AdminImage objects. */
export function MediaPickerDialog(props: MediaPickerProps) {
  // Mounted only while open, so every opening starts with fresh state.
  return props.open ? <Picker {...props} /> : null;
}

interface Data {
  q: string;
  rows: MediaRow[];
  page: number;
  pageCount: number;
}

function Picker({ max, onClose, onPick }: MediaPickerProps) {
  const limit = Math.max(1, Math.floor(max) || 1);
  const titleId = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const [q, setQ] = useState('');
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<{ q: string; message: string } | null>(null);
  const [retry, setRetry] = useState(0);
  const [moreBusy, setMoreBusy] = useState(false);
  const [chosen, setChosen] = useState<MediaRow[]>([]);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      let res;
      try {
        res = await pickerSearchAction({ q, page: 1 });
      } catch {
        res = { ok: false as const, error: 'Sunucuya ulaşılamadı.' };
      }
      if (cancelled) return;
      if (res.ok) {
        setError(null);
        setData({ q, rows: res.data.rows, page: 1, pageCount: res.data.pageCount });
      } else {
        setError({ q, message: res.error });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [q, retry]);

  const loading = (!data || data.q !== q) && error?.q !== q;
  const current = data && data.q === q ? data : null;
  const failed = error && error.q === q ? error.message : null;

  async function more() {
    if (!current || moreBusy) return;
    setMoreBusy(true);
    try {
      const res = await pickerSearchAction({ q, page: current.page + 1 });
      if (!res.ok) {
        setError({ q, message: res.error });
        return;
      }
      setData((d) => {
        if (!d || d.q !== q) return d;
        const seen = new Set(d.rows.map((r) => r.id));
        return {
          ...d,
          rows: [...d.rows, ...res.data.rows.filter((r) => !seen.has(r.id))],
          page: current.page + 1,
          pageCount: res.data.pageCount,
        };
      });
    } finally {
      setMoreBusy(false);
    }
  }

  const toggle = (row: MediaRow) =>
    setChosen((list) => {
      if (list.some((r) => r.id === row.id)) return list.filter((r) => r.id !== row.id);
      if (limit === 1) return [row];
      return list.length >= limit ? list : [...list, row];
    });

  return (
    <dialog
      ref={ref}
      className="a-dialog a-media-picker"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="a-media-picker__head">
        <h2 id={titleId} className="a-h2">
          Kütüphaneden seç
        </h2>
        <SearchInput value={q} onChange={setQ} label="Görsel ara" placeholder="Dosya adı, başlık veya alt metin" />
      </div>

      {failed ? (
        <ErrorState title="Görseller yüklenemedi" detail={failed} retry={() => (setError(null), setRetry((n) => n + 1))} />
      ) : loading ? (
        <ul className="a-media-picker__grid" aria-busy="true" aria-label="Yükleniyor">
          {Array.from({ length: 12 }, (_, i) => (
            <li key={i} className="a-media-skel">
              <Skeleton height="100%" />
            </li>
          ))}
        </ul>
      ) : current && current.rows.length === 0 ? (
        <EmptyState title="Görsel yok">{q ? 'Aramayla eşleşen görsel bulunamadı.' : 'Kütüphanede henüz görsel yok.'}</EmptyState>
      ) : current ? (
        <>
          <ul className="a-media-picker__grid">
            {current.rows.map((row) => {
              const index = chosen.findIndex((r) => r.id === row.id);
              const on = index >= 0;
              return (
                <li key={row.id}>
                  <button
                    type="button"
                    className="a-media-pick"
                    aria-pressed={on}
                    aria-label={row.filename}
                    disabled={!on && limit > 1 && chosen.length >= limit}
                    onClick={() => toggle(row)}
                  >
                    <Image src={row.url} alt="" fill sizes={PICK_SIZES} loading="lazy" />
                    {on && limit > 1 ? <span className="a-media-pick__badge a-mono">{index + 1}</span> : null}
                  </button>
                </li>
              );
            })}
          </ul>
          {current.page < current.pageCount ? (
            <div className="a-media-picker__more">
              <Button variant="secondary" onClick={() => void more()} disabled={moreBusy}>
                {moreBusy ? 'Yükleniyor…' : 'Daha fazla'}
              </Button>
            </div>
          ) : null}
        </>
      ) : null}

      <div className="a-media-picker__foot">
        <p className="a-mono a-muted" aria-live="polite">
          {chosen.length} / {limit}
        </p>
        <div className="a-dialog__actions" style={{ marginTop: 0 }}>
          <Button variant="ghost" onClick={onClose}>
            Vazgeç
          </Button>
          <Button variant="primary" disabled={chosen.length === 0} onClick={() => onPick(chosen.map(toAdminImage))}>
            Seç
          </Button>
        </div>
      </div>
    </dialog>
  );
}
