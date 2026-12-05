'use client';

import { UploadIcon } from '@sanity/icons';
import { Box, Flex, Stack, Text } from '@sanity/ui';
import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import { useClient } from 'sanity';

import { apiVersion } from '../env';

export interface UploadItem {
  id: string;
  name: string;
  percent: number;
  status: 'uploading' | 'done' | 'error';
  error?: string;
}

const CONCURRENCY = 3;
const CLEAR_AFTER_MS = 2500;

interface AssetResponse {
  document?: { _id?: string };
}

/**
 * Uploads image files to the Sanity asset store, three at a time, reporting
 * per-file progress. Resolves with one asset id per input file (same order;
 * `null` for a file that failed or was not an image).
 */
export function useAssetUploads() {
  const client = useClient({ apiVersion });
  const [items, setItems] = useState<UploadItem[]>([]);
  const clearTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (clearTimer.current) clearTimeout(clearTimer.current);
    },
    [],
  );

  const patch = useCallback((id: string, next: Partial<UploadItem>) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...next } : it)));
  }, []);

  const upload = useCallback(
    async (files: File[]): Promise<(string | null)[]> => {
      if (clearTimer.current) clearTimeout(clearTimer.current);
      const batch = files.map((file, i) => ({
        file,
        id: `${Date.now()}-${i}-${file.name}`,
      }));
      setItems(
        batch.map(({ file, id }) => ({
          id,
          name: file.name,
          percent: 0,
          status: file.type.startsWith('image/') ? 'uploading' : 'error',
          error: file.type.startsWith('image/') ? undefined : 'Görsel değil',
        })),
      );

      const results: (string | null)[] = batch.map(() => null);
      let cursor = 0;

      const runOne = (index: number) =>
        new Promise<void>((resolve) => {
          const { file, id } = batch[index]!;
          if (!file.type.startsWith('image/')) return resolve();
          client.observable.assets.upload('image', file, { filename: file.name }).subscribe({
            next: (event) => {
              if (event.type === 'progress') {
                patch(id, { percent: Math.round(event.percent ?? 0) });
              } else if (event.type === 'response') {
                const assetId = (event.body as AssetResponse | undefined)?.document?._id ?? null;
                results[index] = assetId;
                patch(id, { percent: 100, status: assetId ? 'done' : 'error' });
              }
            },
            error: (err: unknown) => {
              patch(id, { status: 'error', error: err instanceof Error ? err.message : 'Yüklenemedi' });
              resolve();
            },
            complete: () => resolve(),
          });
        });

      const worker = async () => {
        while (cursor < batch.length) {
          const index = cursor++;
          await runOne(index);
        }
      };
      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, batch.length) }, worker));

      // Errors stay visible a little longer than successes
      clearTimer.current = setTimeout(() => setItems([]), CLEAR_AFTER_MS * (results.includes(null) ? 3 : 1));
      return results;
    },
    [client, patch],
  );

  return { upload, items, busy: items.some((it) => it.status === 'uploading') };
}

interface ImageUploadZoneProps {
  title: string;
  hint?: string;
  items: UploadItem[];
  busy: boolean;
  disabled?: boolean;
  onFiles: (files: File[]) => void;
}

/** Click-or-drop area for several images, with a progress row per file. */
export function ImageUploadZone({ title, hint, items, busy, disabled, onFiles }: ImageUploadZoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  const pick = (list: FileList | File[] | null | undefined) => {
    const files = Array.from(list ?? []).filter((f) => f.type.startsWith('image/'));
    if (files.length > 0 && !disabled && !busy) onFiles(files);
    if (inputRef.current) inputRef.current.value = '';
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    pick(e.dataTransfer.files);
  };

  return (
    <Stack space={3}>
      <div
        className={`f28-dropzone${over ? ' is-over' : ''}${busy ? ' is-busy' : ''}`}
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled || busy}
        aria-label={title}
        onClick={() => !busy && !disabled && inputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            if (!busy && !disabled) inputRef.current?.click();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
      >
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          disabled={disabled || busy}
          onChange={(e) => pick(e.target.files)}
        />
        <Flex align="center" justify="center" gap={3}>
          <Text size={2} aria-hidden>
            <UploadIcon />
          </Text>
          <Stack space={2}>
            <Text size={1} weight="semibold">
              {title}
            </Text>
            <Text size={1} muted>
              {hint ?? 'Sürükleyip bırakın ya da tıklayıp seçin — birden fazla görsel olabilir'}
            </Text>
          </Stack>
        </Flex>
      </div>

      {items.length > 0 ? (
        <Box as="ul" className="f28-upload-list" aria-live="polite">
          {items.map((it) => (
            <li key={it.id} className={`f28-upload-row is-${it.status}`}>
              <span className="f28-upload-row__name">{it.name}</span>
              <span className="f28-upload-row__bar" aria-hidden>
                <span style={{ width: `${it.percent}%` }} />
              </span>
              <span className="f28-upload-row__state">
                {it.status === 'error' ? (it.error ?? 'Hata') : it.status === 'done' ? 'Tamam' : `${it.percent}%`}
              </span>
            </li>
          ))}
        </Box>
      ) : null}
    </Stack>
  );
}
