'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';

import { Button, ButtonLink } from './Button';
import { ConfirmDialog } from './ConfirmDialog';
import { Icon } from './Icon';
import { StatusBadge } from './StatusBadge';
import { useToast } from './Toast';
import type { DocumentEditor } from './useDocumentEditor';
import { useShortcut } from './useShortcut';

const timeFmt = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' });

function saveLabel(editor: DocumentEditor<Record<string, unknown>>): string {
  switch (editor.saveState) {
    case 'saving':
      return 'Kaydediliyor…';
    case 'dirty':
      return 'Değişiklikler kaydedilecek…';
    case 'error':
      return 'Kaydedilemedi';
    case 'saved':
      return editor.savedAt ? `Kaydedildi · ${timeFmt.format(editor.savedAt)}` : 'Kaydedildi';
    default:
      return editor.exists ? 'Taslak otomatik kaydedilir' : 'Henüz kaydedilmedi';
  }
}

/**
 * Editor page frame: sticky frosted SaveBar (back, title, status, autosave
 * state, Önizle, Taslağı at, Yayınla, Sil) + content column + optional aside.
 * Shortcuts: Ctrl/Cmd+S saves now, Ctrl/Cmd+Enter publishes.
 */
export function EditorLayout<T extends Record<string, unknown>>({
  editor,
  title,
  backHref,
  backLabel = 'Listeye dön',
  previewHref,
  onDelete,
  deleteLabel = 'Bu kaydı sil',
  deleteDescription = 'Taslak ve yayındaki sürüm kalıcı olarak silinir. Bu işlem geri alınamaz.',
  onDiscarded,
  publishProblems = [],
  children,
  aside,
}: {
  editor: DocumentEditor<T>;
  title: string;
  backHref: string;
  backLabel?: string;
  previewHref?: string | null;
  onDelete?: () => Promise<{ ok: boolean; error?: string }>;
  deleteLabel?: string;
  deleteDescription?: string;
  /** Called after "Taslağı at" removed a draft-only document (nothing left). */
  onDiscarded?: () => void;
  /** Client-side checks that disable Yayınla (server re-validates). */
  publishProblems?: string[];
  children: ReactNode;
  aside?: ReactNode;
}) {
  const toast = useToast();
  const [confirm, setConfirm] = useState<'discard' | 'delete' | null>(null);
  const [busy, setBusy] = useState(false);
  const e = editor as unknown as DocumentEditor<Record<string, unknown>>;

  const canPublish =
    editor.exists && publishProblems.length === 0 && !editor.publishing && (editor.status !== 'published' || editor.saveState === 'dirty');
  const canDiscard = editor.exists && editor.status !== 'published';

  const save = async () => {
    const ok = await editor.flush();
    if (ok) toast.success('Taslak kaydedildi.');
  };
  const publish = async () => {
    if (publishProblems.length) {
      toast.error(publishProblems[0]);
      return;
    }
    const ok = await editor.publishNow();
    if (ok) toast.success('Yayınlandı — site birkaç saniye içinde güncellenir.');
  };

  useShortcut('mod+s', () => void save());
  useShortcut('mod+enter', () => void publish());

  const runConfirm = async () => {
    setBusy(true);
    try {
      if (confirm === 'discard') {
        const res = await editor.discardNow();
        if (!res.ok) toast.error(res.error ?? 'Taslak atılamadı.');
        else if (res.values === null) onDiscarded?.();
        else toast.success('Taslak atıldı, yayındaki sürüme dönüldü.');
      } else if (confirm === 'delete' && onDelete) {
        const res = await onDelete();
        if (!res.ok) toast.error(res.error ?? 'Silinemedi.');
      }
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  };

  return (
    <div className="a-editor">
      <div className="a-savebar">
        <Link href={backHref} className="a-iconbtn" aria-label={backLabel} title={backLabel}>
          <Icon name="left" />
        </Link>
        <div className="a-savebar__title">
          <p className="a-savebar__name">{title || 'İsimsiz'}</p>
          <p className="a-savebar__meta">
            <StatusBadge status={editor.status} />
            <span className={`a-savestate is-${editor.saveState}`} aria-live="polite">
              {saveLabel(e)}
            </span>
            {editor.saveState === 'error' ? (
              <button type="button" className="a-link" onClick={() => void save()}>
                Tekrar dene
              </button>
            ) : null}
          </p>
        </div>
        <div className="a-savebar__actions">
          {previewHref ? (
            <ButtonLink href={previewHref} external icon="external" variant="ghost" size="sm">
              Önizle
            </ButtonLink>
          ) : null}
          {canDiscard ? (
            <Button variant="ghost" size="sm" onClick={() => setConfirm('discard')}>
              Taslağı at
            </Button>
          ) : null}
          {onDelete && editor.exists ? (
            <Button variant="ghost" size="sm" icon="trash" iconOnly label={deleteLabel} onClick={() => setConfirm('delete')} />
          ) : null}
          <Button
            variant="primary"
            size="sm"
            onClick={() => void publish()}
            disabled={!canPublish}
            aria-keyshortcuts="Control+Enter Meta+Enter"
            title={publishProblems[0] ?? 'Ctrl/Cmd + Enter'}
          >
            {editor.publishing ? 'Yayınlanıyor…' : 'Yayınla'}
          </Button>
        </div>
      </div>

      {editor.error ? (
        <p className="a-banner a-banner--error" role="alert">
          <Icon name="alert" size={16} /> {editor.error}
        </p>
      ) : null}

      <div className={aside ? 'a-editor__body has-aside' : 'a-editor__body'}>
        <div className="a-editor__main">{children}</div>
        {aside ? <aside className="a-editor__aside">{aside}</aside> : null}
      </div>

      <ConfirmDialog
        open={confirm !== null}
        title={confirm === 'delete' ? deleteLabel : 'Taslak atılsın mı?'}
        confirmLabel={confirm === 'delete' ? 'Kalıcı olarak sil' : 'Taslağı at'}
        busy={busy}
        onCancel={() => setConfirm(null)}
        onConfirm={() => void runConfirm()}
      >
        {confirm === 'delete'
          ? deleteDescription
          : editor.status === 'draft'
            ? 'Bu kayıt hiç yayınlanmadı — taslak atılırsa kayıt tamamen silinir.'
            : 'Yayınlanmamış tüm değişiklikler silinir, yayındaki sürüm kalır.'}
      </ConfirmDialog>
    </div>
  );
}

/** Titled hairline section inside an editor. */
export function EditorSection({ index, title, children }: { index?: string; title: string; children: ReactNode }) {
  return (
    <section className="a-esection">
      <h2 className="a-esection__title">
        {index ? <span className="a-mono a-faint">{index}</span> : null} {title}
      </h2>
      <div className="a-esection__body">{children}</div>
    </section>
  );
}
