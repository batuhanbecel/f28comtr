'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef } from 'react';

import Image from '@/components/Image';
import { AI_WORK_CATEGORIES, type AiWorkCategory, type AiWorkCreditsForm } from '@/lib/admin/aiWork.shared';
import { assetUrl, randomKey } from '@/lib/admin/image';
import type { ArtistOption, DocStatus } from '@/lib/admin/types';
import type { AiWorkEditorForm, AiWorkSeoForm } from '@/lib/admin/workSeo.shared';
import { SEO_DESCRIPTION_MAX, SEO_TITLE_MAX, SITE_TITLE_SUFFIX } from '@/lib/seoFields.shared';
import { coverSizes } from '@/lib/imageSizes';

import { checkSlugAvailable } from '../../_lib/actions';
import { Button } from '../../_ui/Button';
import { EditorLayout, EditorSection } from '../../_ui/EditorLayout';
import { NumberField, SelectField, TextArea, TextField, UrlField } from '../../_ui/Field';
import { Icon } from '../../_ui/Icon';
import { ImageGrid } from '../../_ui/ImageGrid';
import { ReferencePicker } from '../../_ui/ReferencePicker';
import { SerpPreview } from '../../_ui/SerpPreview';
import { SlugField } from '../../_ui/SlugField';
import { TagInput } from '../../_ui/TagInput';
import { useToast } from '../../_ui/Toast';
import { useDocumentEditor } from '../../_ui/useDocumentEditor';
import { deleteAiWork, discardAiWorkDraft, publishAiWork, saveAiWorkDraft, unpublishAiWork } from './actions';

/** Aside cover: 4:5 object-cover, aside is ≤320px wide (full width below 1024px). */
const COVER_SLOTS = [
  { media: '(max-width: 1023px)', width: 100, height: 125 },
  { width: 320, height: 400, unit: 'px' as const },
];
const LEGACY_SLOTS = [{ width: 80, height: 100, unit: 'px' as const }];

export function AiWorkEditor({
  id,
  initial,
  status,
  exists,
  brandKey,
  artists,
}: {
  id: string;
  initial: AiWorkEditorForm;
  status: DocStatus;
  exists: boolean;
  brandKey: string | null;
  artists: ArtistOption[];
}) {
  const router = useRouter();
  const toast = useToast();

  const editor = useDocumentEditor<AiWorkEditorForm>({
    initial,
    initialStatus: status,
    exists,
    save: (changed) => saveAiWorkDraft(id, changed),
    publish: () => publishAiWork(id),
    discard: () => discardAiWorkDraft(id),
  });
  const v = editor.values;
  const set = editor.setField;

  // A new work gets its real URL after the first save, without remounting the editor.
  const announced = useRef(exists);
  useEffect(() => {
    if (!announced.current && editor.exists) {
      announced.current = true;
      window.history.replaceState(null, '', `/admin/ai-works/${id}`);
    }
  }, [editor.exists, id]);

  const checkSlug = useCallback((slug: string) => checkSlugAvailable('aiWork', slug, id), [id]);
  const setCredits = (patch: Partial<AiWorkCreditsForm>) => set('credits', { ...v.credits, ...patch });
  const setSeo = (patch: Partial<AiWorkSeoForm>) => set('seo', { ...v.seo, ...patch });

  const problems: string[] = [];
  if (!v.brand.trim()) problems.push('Marka zorunlu.');
  if (v.images.length === 0 && !v.image) problems.push('En az bir görsel ekleyin.');
  if (!v.slug) problems.push('Slug zorunlu.');

  const coverRef = v.images[0]?.asset._ref ?? v.image?.asset._ref;
  const cover = assetUrl(coverRef);
  const legacyUrl = assetUrl(v.image?.asset._ref);
  const title = [v.brand, v.title].filter(Boolean).join(' — ');

  const moveLegacyIntoImages = () => {
    if (!v.image) return;
    set('images', [{ ...v.image, _key: randomKey() }, ...v.images]);
    set('image', null);
    toast.success('Eski görsel galeriye taşındı.');
  };

  return (
    <EditorLayout
      editor={editor}
      title={title || 'Yeni AI iş'}
      backHref="/admin/ai-works"
      backLabel="AI çalışmalara dön"
      previewHref={editor.status !== 'draft' && v.slug ? `/ai-powered/works/${v.slug}` : null}
      publishProblems={problems}
      docRef={{ id, type: 'aiWork' }}
      onUnpublish={() => unpublishAiWork(id)}
      onDelete={async () => {
        const res = await deleteAiWork(id);
        if (res.ok) {
          toast.success('AI iş çöpe taşındı.');
          router.push('/admin/ai-works');
          router.refresh();
        }
        return res;
      }}
      onDiscarded={() => {
        toast.success('Taslak silindi.');
        router.push('/admin/ai-works');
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
              Önizle yayındaki sürümü açar: <span className="a-mono">/ai-powered/works/{v.slug}</span>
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
          <TextField label="Marka" required value={v.brand} onChange={(x) => set('brand', x)} placeholder="ör. PUMA" maxLength={200} />
          <TextField label="Başlık" value={v.title} onChange={(x) => set('title', x)} placeholder="ör. Speedcat kampanyası" maxLength={200} />
        </div>
        <SelectField<AiWorkCategory>
          label="Tür"
          layout="segmented"
          value={v.category}
          onChange={(x) => set('category', x)}
          options={AI_WORK_CATEGORIES}
        />
        <SlugField
          label="Slug (detay sayfası adresi)"
          required
          value={v.slug}
          onChange={(x) => set('slug', x)}
          source={v.title || v.brand}
          prefix="/ai-powered/works/"
          checkAvailable={checkSlug}
        />
        <div className="a-grid2">
          <NumberField label="Yıl" value={v.year} onChange={(x) => set('year', x)} min={2000} max={2100} placeholder="2026" />
          <TextField label="Ajans" value={v.agency} onChange={(x) => set('agency', x)} hint="Hangi ajansla çalışıldı? (opsiyonel)" />
        </div>
      </EditorSection>

      <EditorSection index="02" title="Görseller">
        <ImageGrid
          value={v.images}
          onChange={(x) => set('images', x)}
          hint="İlk görsel kapak olur ve listede görünür. Sürükleyin ya da oklarla sıralayın; yıldız kapağı seçer."
        />
        {v.image ? (
          <div className="a-legacy">
            <span className="a-legacy__thumb">
              {legacyUrl ? <Image src={legacyUrl} alt="Eski tek görsel" fill sizes={coverSizes(legacyUrl, LEGACY_SLOTS)} className="a-cover" /> : null}
            </span>
            <div className="a-stack">
              <p>Bu işin eski “tek görsel” alanı dolu. Sitede galeri boşsa bu görsel gösterilir.</p>
              <div>
                <Button size="sm" icon="image" onClick={moveLegacyIntoImages}>
                  Galeriye taşı
                </Button>
              </div>
            </div>
          </div>
        ) : null}
      </EditorSection>

      <EditorSection index="03" title="İçerik">
        <TextArea label="Açıklama" rows={5} value={v.description} onChange={(x) => set('description', x)} maxLength={5000} />
        <TagInput label="Etiketler" value={v.tags} onChange={(x) => set('tags', x)} />
        <TextField
          label="Görsel alt metni"
          value={v.imageAlt}
          onChange={(x) => set('imageAlt', x)}
          maxLength={160}
          hint="Ekran okuyucular ve Google için kısa açıklama, ör. “PUMA Speedcat — stüdyoda kırmızı ayakkabı”. Boşsa “Marka — Başlık” kullanılır."
        />
      </EditorSection>

      <EditorSection index="04" title="Künye">
        <ReferencePicker
          label="Fotoğrafçı"
          hint="Bu iş için tek fotoğrafçı."
          options={artists}
          role="PHOTOGRAPHER"
          max={1}
          value={v.credits.photographers}
          onChange={(x) => setCredits({ photographers: x })}
        />
        <ReferencePicker
          label="AI sanatçıları"
          hint="Görev/Ünvan’ında AI Artist işaretli sanatçılar listelenir."
          options={artists}
          role="AI_ARTIST"
          value={v.credits.aiArtistProfiles}
          onChange={(x) => setCredits({ aiArtistProfiles: x })}
        />
        <TagInput
          label="Diğer AI sanatçıları"
          hint="Portfolyosu olmayan (genelde freelance) sanatçılar — isim yeterli."
          value={v.credits.aiArtists}
          onChange={(x) => setCredits({ aiArtists: x })}
        />
        <ReferencePicker
          label="Retoucher’lar"
          options={artists}
          role="RETOUCHER"
          value={v.credits.retouchers}
          onChange={(x) => setCredits({ retouchers: x })}
        />
      </EditorSection>

      <EditorSection index="05" title="Sosyal">
        <UrlField label="Instagram gönderisi" value={v.instagramUrl} onChange={(x) => set('instagramUrl', x)} hint="Bu işin Instagram post linki (opsiyonel)." />
        {brandKey ? (
          <p className="a-hint">
            Eski marka anahtarı: <span className="a-mono">{brandKey}</span> — site filtreyi artık marka adından üretir.
          </p>
        ) : null}
      </EditorSection>

      <EditorSection index="06" title="SEO">
        <p className="a-hint">
          İsteğe bağlı. Boş alanlarda detay sayfası “Marka — Başlık”, açıklama ve kapak görselini kullanır.
        </p>
        <TextField
          label="Arama başlığı"
          value={v.seo.title}
          onChange={(x) => setSeo({ title: x })}
          maxLength={SEO_TITLE_MAX}
          hint={`Site adı eki (“${SITE_TITLE_SUFFIX.trim()}”) otomatik eklenir.`}
        />
        <TextArea
          label="Arama açıklaması"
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
        <SerpPreview
          path={`/ai-powered/works/${v.slug || 'slug'}`}
          title={v.seo.title}
          description={v.seo.description}
          fallbackTitle={title}
          fallbackDescription={v.description || (v.brand ? `${v.brand} · AI-powered work by f/2.8 Production` : '')}
          titleSuffix={SITE_TITLE_SUFFIX}
        />
      </EditorSection>
    </EditorLayout>
  );
}
