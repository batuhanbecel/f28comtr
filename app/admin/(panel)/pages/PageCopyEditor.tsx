'use client';

import { useRouter } from 'next/navigation';
import { useId, useRef, useState } from 'react';

import type { PageDocConfig } from '@/lib/admin/pageFields';
import type { DocStatus } from '@/lib/admin/types';

import { EditorLayout, EditorSection } from '../../_ui/EditorLayout';
import { useToast } from '../../_ui/Toast';
import { useDocumentEditor } from '../../_ui/useDocumentEditor';
import { discardPageCopyDraft, publishPageCopy, savePageCopyDraft } from './actions';
import { PageFieldInput } from './PageFieldInput';

type Values = Record<string, unknown>;

export function PageCopyEditor({
  config,
  initial,
  status,
  exists,
}: {
  config: PageDocConfig;
  initial: Values;
  status: DocStatus;
  exists: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const tabsId = useId();
  const [group, setGroup] = useState(config.groups[0].id);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const editor = useDocumentEditor<Values>({
    initial,
    initialStatus: status,
    exists,
    save: (changed) => savePageCopyDraft(config.type, changed),
    publish: () => publishPageCopy(config.type),
    discard: () => discardPageCopyDraft(config.type),
  });

  const onTabKey = (e: React.KeyboardEvent, i: number) => {
    const last = config.groups.length - 1;
    const next = e.key === 'ArrowRight' ? (i === last ? 0 : i + 1) : e.key === 'ArrowLeft' ? (i === 0 ? last : i - 1) : -1;
    if (next < 0) return;
    e.preventDefault();
    const id = config.groups[next].id;
    setGroup(id);
    tabRefs.current[id]?.focus();
  };

  const current = config.groups.find((g) => g.id === group) ?? config.groups[0];
  const fields = config.fields.filter((f) => f.group === current.id);

  return (
    <EditorLayout
      editor={editor}
      title={config.title}
      backHref="/admin/pages"
      backLabel="Sayfa metinlerine dön"
      previewHref={config.previewHref}
      docRef={{ id: config.type, type: config.type }}
      caps={{ publish: 'pages.edit' }}
      onDiscarded={() => {
        toast.success('Taslak silindi.');
        router.push('/admin/pages');
        router.refresh();
      }}
      aside={
        <div className="a-stack">
          <p className="a-hint">{config.intro}</p>
          <p className="a-hint">
            Önizle yayındaki sürümü açar. Yayınla’ya basana kadar değişiklikler taslakta kalır.
          </p>
          <p className="a-hint">
            <kbd className="a-kbd">Ctrl S</kbd> kaydet · <kbd className="a-kbd">Ctrl Enter</kbd> yayınla
          </p>
        </div>
      }
    >
      <div className="a-stack-lg">
        <div className="a-langtabs" role="tablist" aria-label={`${config.title} bölümleri`} style={{ flexWrap: 'wrap', justifySelf: 'start' }}>
          {config.groups.map((g, i) => (
            <button
              key={g.id}
              ref={(el) => {
                tabRefs.current[g.id] = el;
              }}
              type="button"
              role="tab"
              id={`${tabsId}-tab-${g.id}`}
              aria-selected={g.id === current.id}
              aria-controls={`${tabsId}-panel`}
              tabIndex={g.id === current.id ? 0 : -1}
              className={`a-langtab ${g.id === current.id ? 'is-on' : ''}`}
              style={{ padding: '0 0.85rem' }}
              onClick={() => setGroup(g.id)}
              onKeyDown={(e) => onTabKey(e, i)}
            >
              {g.title}
            </button>
          ))}
        </div>

        <div role="tabpanel" id={`${tabsId}-panel`} aria-labelledby={`${tabsId}-tab-${current.id}`}>
          <EditorSection title={current.title}>
            {fields.map((f) => (
              <PageFieldInput key={f.name} field={f} value={editor.values[f.name]} onChange={(next) => editor.setField(f.name, next)} />
            ))}
          </EditorSection>
        </div>
      </div>
    </EditorLayout>
  );
}
