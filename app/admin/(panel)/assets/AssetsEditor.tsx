'use client';

import { useRouter } from 'next/navigation';

import { assetUrl } from '@/lib/admin/image';
import { SITE_ASSETS_FIELDS, TRANSFER_IMAGES_FIELD } from '@/lib/admin/pageFields';
import type { AdminImage, DocStatus } from '@/lib/admin/types';

import { EditorLayout, EditorSection } from '../../_ui/EditorLayout';
import { ImageGrid } from '../../_ui/ImageGrid';
import { useToast } from '../../_ui/Toast';
import { useDocumentEditor } from '../../_ui/useDocumentEditor';
import { discardAssetsDraft, publishAssets, saveAssetsDraft } from './actions';

type Values = Record<string, unknown>;
const asImages = (v: unknown): AdminImage[] => (Array.isArray(v) ? (v as AdminImage[]) : []);

const LANDING = SITE_ASSETS_FIELDS[0];
const LOGO_FIELDS = SITE_ASSETS_FIELDS[1].fields ?? [];
/** Logo groups whose brand names become the images' alt text on the site. */
const NAMED = new Set(['clients', 'partners']);

export function AssetsEditor({
  initial,
  status,
  exists,
  names,
}: {
  initial: Values;
  status: DocStatus;
  exists: boolean;
  /** asset _id → readable brand name (from the original filename, lib/logoNames). */
  names: Record<string, string>;
}) {
  const router = useRouter();
  const toast = useToast();
  const editor = useDocumentEditor<Values>({
    initial,
    initialStatus: status,
    exists,
    save: (changed) => saveAssetsDraft(changed),
    publish: () => publishAssets(),
    discard: () => discardAssetsDraft(),
  });
  const logos = (editor.values.logos && typeof editor.values.logos === 'object' ? editor.values.logos : {}) as Values;
  const setLogos = (name: string, next: AdminImage[]) => editor.setField('logos', { ...logos, [name]: next });

  return (
    <EditorLayout
      editor={editor}
      title="Site görselleri & logolar"
      backHref="/admin"
      backLabel="Panele dön"
      previewHref="/about"
      docRef={{ id: 'siteAssets', type: 'siteAssets' }}
      caps={{ publish: 'assets.edit' }}
      onDiscarded={() => {
        toast.success('Taslak silindi.');
        router.push('/admin');
        router.refresh();
      }}
      aside={
        <div className="a-stack">
          <p className="a-hint">
            Logolar sitede her müşterinin kendi çizimine kırpılır; alt metin dosya adından türetilen marka adıdır.
          </p>
          <p className="a-hint">
            İlk görsel öndedir. Sürükleyin ya da oklarla sıralayın. Yayınla’ya basana kadar değişiklikler taslakta kalır.
          </p>
          <p className="a-hint">
            <kbd className="a-kbd">Ctrl S</kbd> kaydet · <kbd className="a-kbd">Ctrl Enter</kbd> yayınla
          </p>
        </div>
      }
    >
      <EditorSection index="01" title="Anasayfa görselleri">
        <ImageGrid
          label={LANDING.title}
          hint={LANDING.description}
          value={asImages(editor.values.landingImages)}
          onChange={(next) => editor.setField('landingImages', next)}
        />
      </EditorSection>
      <EditorSection index="02" title={TRANSFER_IMAGES_FIELD.title}>
        <ImageGrid
          label={TRANSFER_IMAGES_FIELD.title}
          hint={TRANSFER_IMAGES_FIELD.description}
          value={asImages(editor.values.transferImages)}
          onChange={(next) => editor.setField('transferImages', next)}
          max={TRANSFER_IMAGES_FIELD.max}
          withAlt={TRANSFER_IMAGES_FIELD.withAlt}
        />
      </EditorSection>
      {LOGO_FIELDS.map((f, i) => {
        const value = asImages(logos[f.name]);
        const brandNames = NAMED.has(f.name)
          ? value.map((img) => names[img.asset._ref]).filter((n): n is string => Boolean(n))
          : [];
        return (
          <EditorSection key={f.name} index={String(i + 3).padStart(2, '0')} title={f.title}>
            <ImageGrid label={f.title} hint={f.description} value={value} onChange={(next) => setLogos(f.name, next)} />
            {brandNames.length ? (
              <p className="a-hint">
                Sitedeki alt metinler: <span className="a-mono">{brandNames.join(' · ')}</span>
              </p>
            ) : null}
            {value.length > 0 && !value.some((img) => assetUrl(img.asset._ref)) ? (
              <p className="a-warn">Görsel adresleri çözülemedi.</p>
            ) : null}
          </EditorSection>
        );
      })}
    </EditorLayout>
  );
}
