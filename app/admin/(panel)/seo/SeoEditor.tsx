'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';

import type { DocStatus } from '@/lib/admin/types';

import { EditorLayout, EditorSection } from '../../_ui/EditorLayout';
import { SelectField, TextArea, TextField } from '../../_ui/Field';
import { useToast } from '../../_ui/Toast';
import { useDocumentEditor } from '../../_ui/useDocumentEditor';
import { deleteSeo, discardSeoDraft, publishSeo, saveSeoDraft, unpublishSeo } from './actions';
import { SEO_DESCRIPTION_MAX, SEO_PAGE_KEYS, SEO_TITLE_MAX, seoPageLabel, type SeoForm, type SeoLang } from './shared';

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

  const problems: string[] = [];
  if (!v.pageKey) problems.push('Sayfa seçin.');
  else if (takenKeys.includes(v.pageKey)) problems.push('Bu sayfa için zaten bir SEO düzenlemesi var.');

  const back = () => {
    router.push('/admin/seo');
    router.refresh();
  };
  const preview = (lang: 'tr' | 'en') => ({
    title: v[lang]?.title || '—',
    description: v[lang]?.description || 'Açıklama yok.',
  });
  const tr = preview('tr');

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
          <div>
            <p className="a-label">Arama sonucu (TR)</p>
            <p style={{ margin: '0.25rem 0 0', fontWeight: 600 }}>{tr.title}</p>
            <p className="a-hint" style={{ margin: 0 }}>
              {tr.description}
            </p>
          </div>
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
          <p className="a-hint">Boş bırakılan alan için sitenin varsayılan başlığı ve açıklaması kullanılır.</p>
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
    </EditorLayout>
  );
}
