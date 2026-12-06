'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';

import Image from '@/components/Image';
import { assetUrl } from '@/lib/admin/image';
import type { ProductionEditorForm, ProductionSeoForm } from '@/lib/admin/workSeo.shared';
import type { ArtistOption, DocStatus } from '@/lib/admin/types';
import { coverSizes } from '@/lib/imageSizes';
import { SEO_DESCRIPTION_MAX, SEO_TITLE_MAX, SITE_TITLE_SUFFIX } from '@/lib/seoFields.shared';

import { checkSlugAvailable } from '../../_lib/actions';
import { EditorLayout, EditorSection } from '../../_ui/EditorLayout';
import { NumberField, SelectField, TextField } from '../../_ui/Field';
import { Icon } from '../../_ui/Icon';
import { ImageGrid } from '../../_ui/ImageGrid';
import { LocalizedField } from '../../_ui/LocalizedField';
import { ReferencePicker } from '../../_ui/ReferencePicker';
import { SerpPreview } from '../../_ui/SerpPreview';
import { SlugField } from '../../_ui/SlugField';
import { useToast } from '../../_ui/Toast';
import { useDocumentEditor } from '../../_ui/useDocumentEditor';
import { deleteProduction, discardProductionDraft, publishProduction, saveProductionDraft, unpublishProduction } from './actions';

/** Aside cover: 4:5 object-cover, aside is ≤320px wide (full width below 1024px). */
const COVER_SLOTS = [
  { media: '(max-width: 1023px)', width: 100, height: 125 },
  { width: 320, height: 400, unit: 'px' as const },
];

export function ProductionEditor({
  id,
  initial,
  status,
  exists,
  artists,
}: {
  id: string;
  initial: ProductionEditorForm;
  status: DocStatus;
  exists: boolean;
  artists: ArtistOption[];
}) {
  const router = useRouter();
  const toast = useToast();

  const editor = useDocumentEditor<ProductionEditorForm>({
    initial,
    initialStatus: status,
    exists,
    save: (changed) => saveProductionDraft(id, changed),
    publish: () => publishProduction(id),
    discard: () => discardProductionDraft(id),
  });
  const v = editor.values;
  const set = editor.setField;

  const announced = useRef(exists);
  useEffect(() => {
    if (!announced.current && editor.exists) {
      announced.current = true;
      window.history.replaceState(null, '', `/admin/production/${id}`);
    }
  }, [editor.exists, id]);

  const checkSlug = useCallback((slug: string) => checkSlugAvailable('productionProject', slug, id), [id]);
  const setSeo = (patch: Partial<ProductionSeoForm>) => set('seo', { ...v.seo, ...patch });
  const [serpLang, setSerpLang] = useState<'tr' | 'en'>('tr');

  const problems: string[] = [];
  if (!v.brand.trim()) problems.push('Marka zorunlu.');
  if (!v.title.trim()) problems.push('Proje başlığı zorunlu.');
  if (v.images.length === 0) problems.push('En az bir görsel ekleyin.');
  if (!v.slug) problems.push('Slug zorunlu.');

  const cover = assetUrl(v.images[0]?.asset._ref);
  const title = [v.brand, v.title].filter(Boolean).join(' — ');

  return (
    <EditorLayout
      editor={editor}
      title={title || 'Yeni proje'}
      backHref="/admin/production"
      backLabel="Prodüksiyona dön"
      previewHref={editor.status !== 'draft' && v.slug ? `/production/works/${v.slug}` : null}
      publishProblems={problems}
      docRef={{ id, type: 'productionProject' }}
      onUnpublish={() => unpublishProduction(id)}
      onDelete={async () => {
        const res = await deleteProduction(id);
        if (res.ok) {
          toast.success('Proje çöpe taşındı.');
          router.push('/admin/production');
          router.refresh();
        }
        return res;
      }}
      onDiscarded={() => {
        toast.success('Taslak silindi.');
        router.push('/admin/production');
        router.refresh();
      }}
      aside={
        <div className="a-stack">
          <div className="a-asidecover">
            {cover ? (
              <Image src={cover} alt={v.imageAlt || title || 'Kapak'} fill sizes={coverSizes(cover, COVER_SLOTS)} className="a-cover" />
            ) : (
              <span className="a-workcard__noimg">
                <Icon name="image" /> Kapak yok
              </span>
            )}
          </div>
          <div>
            <p className="a-label">Yayın kontrolü</p>
            {problems.length ? (
              <ul className="a-checklist">
                {problems.map((p) => (
                  <li key={p} className="a-warn">
                    <Icon name="alert" size={14} /> {p}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="a-ok">
                <Icon name="check" size={14} /> Yayına hazır
              </p>
            )}
          </div>
          {editor.status !== 'draft' && v.slug ? (
            <p className="a-hint">
              Önizle yayındaki sürümü açar: <span className="a-mono">/production/works/{v.slug}</span>
            </p>
          ) : null}
          <p className="a-hint">
            <kbd className="a-kbd">Ctrl S</kbd> kaydet · <kbd className="a-kbd">Ctrl Enter</kbd> yayınla
          </p>
        </div>
      }
    >
      <EditorSection index="01" title="Temel">
        <div className="a-grid2">
          <TextField label="Marka / müşteri" required value={v.brand} onChange={(x) => set('brand', x)} placeholder="ör. Galatasaray" maxLength={200} />
          <TextField
            label="Proje başlığı"
            required
            value={v.title}
            onChange={(x) => set('title', x)}
            placeholder="ör. 2026 sezon forma lansmanı"
            maxLength={200}
            hint="Cümle düzeninde yazın (yalnızca ilk harf büyük)."
          />
        </div>
        <SlugField
          label="Slug (detay sayfası adresi)"
          required
          value={v.slug}
          onChange={(x) => set('slug', x)}
          source={[v.brand, v.title].filter(Boolean).join(' ')}
          prefix="/production/works/"
          checkAvailable={checkSlug}
        />
        <div className="a-grid2">
          <NumberField label="Yıl" value={v.year} onChange={(x) => set('year', x)} min={2000} max={2100} placeholder="2026" />
          <TextField label="Ajans" value={v.agency} onChange={(x) => set('agency', x)} hint="Projeyi getiren kreatif ajans (opsiyonel)." />
        </div>
        <LocalizedField
          label="Kısa açıklama"
          multiline
          rows={4}
          value={v.description}
          onChange={(x) => set('description', x)}
          maxLength={3000}
          hint="2–3 cümle. Detay sayfasında başlığın yanında görünür."
        />
      </EditorSection>

      <EditorSection index="02" title="Görseller">
        <ImageGrid
          value={v.images}
          onChange={(x) => set('images', x)}
          hint="İlk görsel kapak olur (liste ve sosyal paylaşım). Sürükleyin ya da oklarla sıralayın; yıldız kapağı seçer."
        />
        <TextField
          label="Görsel alt metni"
          value={v.imageAlt}
          onChange={(x) => set('imageAlt', x)}
          maxLength={160}
          hint="Ekran okuyucular ve Google için kısa açıklama. Boşsa “Marka — Başlık” kullanılır."
        />
      </EditorSection>

      <EditorSection index="03" title="Künye">
        <ReferencePicker
          label="Fotoğrafçılar"
          options={artists}
          role="PHOTOGRAPHER"
          value={v.photographers}
          onChange={(x) => set('photographers', x)}
        />
        <ReferencePicker label="Retoucher’lar" options={artists} role="RETOUCHER" value={v.retouchers} onChange={(x) => set('retouchers', x)} />
      </EditorSection>

      <EditorSection index="04" title="SEO">
        <p className="a-hint">
          İsteğe bağlı. Boş alanlarda detay sayfası “Marka — Başlık”, kısa açıklama ve kapak görselini kullanır.
        </p>
        <LocalizedField
          label="Arama başlığı"
          value={v.seo.title}
          onChange={(x) => setSeo({ title: x })}
          maxLength={SEO_TITLE_MAX}
          hint={`Site adı eki (“${SITE_TITLE_SUFFIX.trim()}”) otomatik eklenir.`}
        />
        <LocalizedField
          label="Arama açıklaması"
          multiline
          rows={3}
          value={v.seo.description}
          onChange={(x) => setSeo({ description: x })}
          maxLength={SEO_DESCRIPTION_MAX}
          hint="Meta açıklama. 150–160 karakter idealdir."
        />
        <ImageGrid
          label="Paylaşım görseli (OG)"
          hint="Sosyal medyada paylaşılınca görünür. 1200×630 önerilir; boşsa kapak görseli kullanılır."
          max={1}
          value={v.seo.ogImage ? [v.seo.ogImage] : []}
          onChange={(next) => setSeo({ ogImage: next[0] ?? null })}
        />
        <SelectField<'tr' | 'en'>
          label="Önizleme dili"
          layout="segmented"
          value={serpLang}
          onChange={setSerpLang}
          options={[
            { value: 'tr', label: 'Türkçe' },
            { value: 'en', label: 'İngilizce' },
          ]}
        />
        <SerpPreview
          path={`/production/works/${v.slug || 'slug'}`}
          title={v.seo.title?.[serpLang] ?? ''}
          description={v.seo.description?.[serpLang] ?? ''}
          fallbackTitle={title}
          fallbackDescription={
            v.description?.[serpLang] ||
            v.description?.en ||
            v.description?.tr ||
            (v.brand ? `${v.brand} · Production by f/2.8` : '')
          }
          titleSuffix={SITE_TITLE_SUFFIX}
        />
      </EditorSection>
    </EditorLayout>
  );
}
