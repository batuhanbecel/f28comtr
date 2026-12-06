'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import type { DocStatus } from '@/lib/admin/types';
import { SITE_TITLE_SUFFIX } from '@/lib/seoFields.shared';
import { translations, type Lang } from '@/lib/translations';

import { EditorLayout, EditorSection } from '../../_ui/EditorLayout';
import { SelectField, TextArea, TextField } from '../../_ui/Field';
import { ImageGrid } from '../../_ui/ImageGrid';
import { SerpPreview } from '../../_ui/SerpPreview';
import { useToast } from '../../_ui/Toast';
import { useDocumentEditor } from '../../_ui/useDocumentEditor';
import { deleteSeo, discardSeoDraft, publishSeo, saveSeoDraft, unpublishSeo } from './actions';
import {
  canonicalError,
  SEO_DESCRIPTION_MAX,
  SEO_EXTRAS_KEYS,
  SEO_PAGE_KEYS,
  SEO_PAGE_PATHS,
  SEO_TITLE_MAX,
  seoPageLabel,
  type SeoForm,
  type SeoLang,
} from './shared';

/** The site's built-in title/description for a page (lib/translations.ts → seo), shown when a field is empty. */
function builtInSeo(pageKey: string, lang: Lang): { title: string; description: string } {
  const entry = (translations[lang].seo as Record<string, Record<string, string> | undefined>)[pageKey];
  return {
    title: entry?.title ?? entry?.titleTemplate ?? '',
    description: entry?.description ?? entry?.descriptionTemplate ?? '',
  };
}

const TITLE_IDEAL = 60;
const DESC_IDEAL = 160;

function LangFields({
  label,
  value,
  onChange,
}: {
  label: string;
  value: SeoLang | null;
  onChange: (v: SeoLang) => void;
}) {
  const title = value?.title ?? '';
  const description = value?.description ?? '';
  const set = (patch: SeoLang) => onChange({ ...(value ?? {}), ...patch });
  return (
    <>
      <TextField
        label={`Başlık (${label})`}
        value={title}
        onChange={(x) => set({ title: x })}
        maxLength={SEO_TITLE_MAX}
        hint={`Arama sonucu başlığı. ${TITLE_IDEAL} karakterin altı idealdir.`}
        error={title.length > TITLE_IDEAL ? `${TITLE_IDEAL} karakteri aştı; arama sonuçlarında kesilebilir.` : undefined}
      />
      <TextArea
        label={`Açıklama (${label})`}
        rows={3}
        value={description}
        onChange={(x) => set({ description: x })}
        maxLength={SEO_DESCRIPTION_MAX}
        hint={`Meta açıklama. 150–${DESC_IDEAL} karakter idealdir.`}
        error={description.length > DESC_IDEAL ? `${DESC_IDEAL} karakteri aştı; arama sonuçlarında kesilebilir.` : undefined}
      />
    </>
  );
}

export function SeoEditor({
  id,
  initial,
  status,
  exists,
  takenKeys,
}: {
  id: string;
  initial: SeoForm;
  status: DocStatus;
  exists: boolean;
  takenKeys: string[];
}) {
  const router = useRouter();
  const toast = useToast();
  const editor = useDocumentEditor<SeoForm>({
    initial,
    initialStatus: status,
    exists,
    save: (changed) => saveSeoDraft(id, changed),
    publish: () => publishSeo(id),
    discard: () => discardSeoDraft(id),
  });
  const v = editor.values;
  const set = editor.setField;

  // A new entry gets its real URL after the first save, without remounting the editor.
  const announced = useRef(exists);
  useEffect(() => {
    if (!announced.current && editor.exists) {
      announced.current = true;
      window.history.replaceState(null, '', `/admin/seo/${id}`);
    }
  }, [editor.exists, id]);

  const [serpLang, setSerpLang] = useState<Lang>('tr');
  const extrasApply = SEO_EXTRAS_KEYS.includes(v.pageKey);
  const canonicalProblem = canonicalError(v.canonical);

  const problems: string[] = [];
  if (!v.pageKey) problems.push('Sayfa seçin.');
  else if (takenKeys.includes(v.pageKey)) problems.push('Bu sayfa için zaten bir SEO düzenlemesi var.');
  if (canonicalProblem) problems.push(canonicalProblem);

  const back = () => {
    router.push('/admin/seo');
    router.refresh();
  };
  const builtIn = builtInSeo(v.pageKey, serpLang);

  return (
    <EditorLayout
      editor={editor}
      title={seoPageLabel(v.pageKey) || 'Yeni SEO düzenlemesi'}
      backHref="/admin/seo"
      backLabel="SEO listesine dön"
      publishProblems={problems}
      docRef={{ id, type: 'seoOverride' }}
      caps={{ publish: 'seo.edit', trash: 'seo.edit', unpublish: 'seo.edit' }}
      onUnpublish={() => unpublishSeo(id)}
      onDelete={async () => {
        const res = await deleteSeo(id);
        if (res.ok) {
          toast.success('SEO düzenlemesi çöpe taşındı.');
          back();
        }
        return res;
      }}
      onDiscarded={() => {
        toast.success('Taslak silindi.');
        back();
      }}
      aside={
        <div className="a-stack">
          <SelectField<Lang>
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
            path={SEO_PAGE_PATHS[v.pageKey] ?? '/'}
            title={v[serpLang]?.title ?? ''}
            description={v[serpLang]?.description ?? ''}
            fallbackTitle={builtIn.title}
            fallbackDescription={builtIn.description}
            titleSuffix={v.pageKey === 'home' ? '' : SITE_TITLE_SUFFIX}
            noindex={extrasApply && v.noindex}
          />
          <div>
            <p className="a-label">Yayın kontrolü</p>
            {problems.length ? (
              <ul className="a-checklist">
                {problems.map((p) => (
                  <li key={p} className="a-warn">
                    {p}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="a-ok">Yayına hazır</p>
            )}
          </div>
          <p className="a-hint">
            Boş bırakılan alan için sitenin varsayılan başlığı ve açıklaması kullanılır. Sayfa metinlerindeki SEO alanı
            doluysa o önceliklidir.
          </p>
        </div>
      }
    >
      <EditorSection index="01" title="Sayfa">
        <SelectField
          label="Hangi sayfa?"
          required
          value={v.pageKey}
          onChange={(x) => set('pageKey', x)}
          options={[
            ...(v.pageKey ? [] : [{ value: '', label: 'Seçin…' }]),
            ...SEO_PAGE_KEYS.map((p) => ({
              value: p.value as string,
              label: takenKeys.includes(p.value) ? `${p.label} (kullanımda)` : p.label,
            })),
          ]}
        />
      </EditorSection>
      <EditorSection index="02" title="Türkçe">
        <LangFields label="TR" value={v.tr} onChange={(x) => set('tr', x)} />
      </EditorSection>
      <EditorSection index="03" title="İngilizce">
        <LangFields label="EN" value={v.en} onChange={(x) => set('en', x)} />
      </EditorSection>
      <EditorSection index="04" title="Paylaşım ve dizinleme">
        {v.pageKey && !extrasApply ? (
          <p className="a-hint">
            Bu bir şablon kaydı; paylaşım görseli, noindex ve kanonik adres yalnızca tekil sayfalarda uygulanır.
          </p>
        ) : null}
        <ImageGrid
          label="Paylaşım görseli (OG)"
          hint="Sosyal medyada paylaşılınca görünür. 1200×630 önerilir. Boşsa sitenin otomatik paylaşım görseli kullanılır."
          max={1}
          value={v.ogImage ? [v.ogImage] : []}
          onChange={(next) => set('ogImage', next[0] ?? null)}
        />
        <SelectField<'index' | 'noindex'>
          label="Arama motorları"
          layout="segmented"
          value={v.noindex ? 'noindex' : 'index'}
          onChange={(x) => set('noindex', x === 'noindex')}
          options={[
            { value: 'index', label: 'Listelensin' },
            { value: 'noindex', label: 'Gizle (noindex)' },
          ]}
          hint="Gizle seçilirse sayfa Google sonuçlarında listelenmez. Emin değilseniz “Listelensin” bırakın."
        />
        <TextField
          label="Kanonik adres"
          value={v.canonical}
          onChange={(x) => set('canonical', x)}
          maxLength={500}
          placeholder="/production veya https://…"
          hint="Yalnızca bu içerik başka bir adreste de yayındaysa doldurun. Boşsa sayfanın kendi adresi kullanılır."
          error={canonicalProblem}
        />
      </EditorSection>
    </EditorLayout>
  );
}
