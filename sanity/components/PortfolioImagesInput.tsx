'use client';

import { ImageIcon } from '@sanity/icons';
import { Button, Card, Flex, Stack, Text, useToast } from '@sanity/ui';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  PatchEvent,
  type ArrayOfObjectsInputProps,
  insert,
  set,
  setIfMissing,
  unset,
} from 'sanity';
import { randomKey } from '@sanity/util/content';

import { F28_GALLERY_COLUMNS_WIDE, F28_GALLERY_THUMB_HEIGHT_WIDE } from '../lib/galleryGrid';
import { imagePreviewUrl } from '../lib/imagePreview';
import { ArrayItemEditLayer, openArrayItem } from './ArrayItemEditLayer';
import { DraggableImageGrid, reorderArray } from './DraggableImageGrid';
import { ImageUploadZone, useAssetUploads } from './ImageUploadZone';

type PortfolioImage = {
  _key: string;
  _type: 'image';
  asset?: { _ref?: string; _type?: string };
  alt?: string;
};

/** True when the array's image type declares an `alt` field (enables the inline alt editor). */
function hasAltField(props: ArrayOfObjectsInputProps): boolean {
  const imageType = props.schemaType.of.find((t) => t.name === 'image') as
    | { fields?: { name: string }[] }
    | undefined;
  return !!imageType?.fields?.some((f) => f.name === 'alt');
}

export function PortfolioImagesInput(props: ArrayOfObjectsInputProps) {
  const { value = [], onChange, readOnly, members, onItemOpen } = props;
  const images = value as PortfolioImage[];
  const toast = useToast();
  const { upload, items: uploads, busy } = useAssetUploads();
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const altEditable = useMemo(() => hasAltField(props), [props]);

  // Handlers read the latest array from a ref: uploads and undo outlive a render.
  const latest = useRef(images);
  useEffect(() => {
    latest.current = images;
  });

  const openImage = useCallback(
    (index: number) => {
      const item = latest.current[index];
      if (!item?._key) return;
      setSelectedKey(item._key);
      openArrayItem({ members, onItemOpen }, item._key);
    },
    [members, onItemOpen],
  );

  const handleFiles = useCallback(
    async (files: File[]) => {
      if (readOnly) return;
      const assetIds = await upload(files);
      const uploaded: PortfolioImage[] = assetIds
        .filter((id): id is string => !!id)
        .map((id) => ({
          _type: 'image',
          _key: randomKey(12),
          asset: { _type: 'reference', _ref: id },
        }));
      if (uploaded.length === 0) {
        toast.push({ status: 'error', title: 'Görsel yüklenemedi', closable: true });
        return;
      }
      // New images go first, in the order the files were chosen
      onChange(PatchEvent.from([setIfMissing([]), insert(uploaded, 'before', [0])]));
      const first = uploaded[0];
      if (first?._key) {
        setSelectedKey(first._key);
        // Single file: open the crop dialog straight away. Several: leave the grid in view.
        if (uploaded.length === 1) setTimeout(() => openArrayItem({ members, onItemOpen }, first._key), 0);
      }
    },
    [members, onChange, onItemOpen, readOnly, toast, upload],
  );

  const removeAt = useCallback(
    (index: number) => {
      if (readOnly) return;
      const item = latest.current[index];
      if (!item?._key) return;
      const removed = item;
      const at = index;
      setSelectedKey((k) => (k === removed._key ? null : k));
      onChange(PatchEvent.from(unset([{ _key: removed._key }])));
      toast.push({
        status: 'info',
        title: 'Görsel kaldırıldı',
        duration: 8000,
        closable: true,
        description: (
          <Button
            mode="ghost"
            fontSize={1}
            padding={2}
            text="Geri al"
            onClick={() => {
              const len = latest.current.length;
              onChange(
                PatchEvent.from([
                  setIfMissing([]),
                  at >= len ? insert([removed], 'after', [-1]) : insert([removed], 'before', [at]),
                ]),
              );
            }}
          />
        ),
      });
    },
    [onChange, readOnly, toast],
  );

  const handleReorder = useCallback(
    (fromIndex: number, toIndex: number) => {
      if (readOnly) return;
      onChange(PatchEvent.from(set(reorderArray(latest.current, fromIndex, toIndex))));
    },
    [onChange, readOnly],
  );

  const handleAlt = useCallback(
    (index: number, alt: string) => {
      const item = latest.current[index];
      if (!item?._key) return;
      onChange(
        PatchEvent.from(alt ? set(alt, [{ _key: item._key }, 'alt']) : unset([{ _key: item._key }, 'alt'])),
      );
    },
    [onChange],
  );

  const gridItems = useMemo(
    () =>
      images.map((item, index) => ({
        id: item._key,
        previewUrl: imagePreviewUrl(item),
        label: `${String(index + 1).padStart(2, '0')}${index === 0 ? ' · Kapak' : ''}`,
        alt: item.alt,
      })),
    [images],
  );

  return (
    <Stack className="f28-gallery-wide" space={4}>
      {!readOnly ? (
        <ImageUploadZone
          title="Görsel ekle"
          hint="Sürükleyip bırakın ya da tıklayın — en başa eklenir"
          items={uploads}
          busy={busy}
          onFiles={(files) => void handleFiles(files)}
        />
      ) : null}

      <Text size={1} muted className="f28-mono">
        {images.length} görsel
        {readOnly
          ? ''
          : ' — tutamaçla sürükleyin ya da ok düğmeleriyle taşıyın; yıldız kapak yapar; kırpma ve hotspot için görsele tıklayın'}
      </Text>

      {images.length === 0 ? (
        <Card padding={4} radius={0} tone="transparent" border>
          <Flex align="center" gap={2} justify="center">
            <ImageIcon />
            <Text size={1} muted>
              Henüz görsel yok. Yukarıdaki alana bırakın.
            </Text>
          </Flex>
        </Card>
      ) : (
        <DraggableImageGrid
          items={gridItems}
          columns={F28_GALLERY_COLUMNS_WIDE}
          thumbHeight={F28_GALLERY_THUMB_HEIGHT_WIDE}
          readOnly={!!readOnly}
          selectedId={selectedKey ?? undefined}
          instantRemove
          onReorder={readOnly ? undefined : handleReorder}
          onRemove={removeAt}
          onItemClick={readOnly ? undefined : openImage}
          onAltChange={altEditable && !readOnly ? handleAlt : undefined}
        />
      )}

      <ArrayItemEditLayer {...props} />
    </Stack>
  );
}
