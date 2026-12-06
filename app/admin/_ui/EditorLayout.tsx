'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type MouseEvent, type ReactNode } from 'react';

import { isDuplicateType } from '@/lib/admin/duplicate.shared';
import type { Capability } from '@/lib/admin/permissions';
import { previewRouteHref } from '@/lib/admin/preview.shared';
import { isReviewDocType } from '@/lib/admin/review.shared';
import { adminRevisionsHref, adminScheduleHref } from '@/lib/admin/routes';

import { duplicateDocumentAction } from '../_lib/editorActions';
import { useAdminUser } from './AdminUserContext';
import { Button } from './Button';
import { ConfirmDialog } from './ConfirmDialog';
import { Icon } from './Icon';
import { LockBanner } from './LockBanner';
import { ReviewBanner, ReviewRequestButton } from './ReviewControls';
import { ShareLinkButton } from './ShareLinkButton';
import { StatusBadge } from './StatusBadge';
import { useToast } from './Toast';
import type { DocumentEditor } from './useDocumentEditor';
import { useEditorPresence } from './useEditorPresence';
import { useShortcut } from './useShortcut';
import './editorExtras.css';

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

/** Types that can be scheduled (F4 /admin/schedule/new). */
const SCHEDULABLE_TYPES = new Set(['aiWork', 'photographer', 'productionProject', 'seoOverride']);

export const TRASH_CONFIRM_TEXT = 'İçerik siteden kalkar ve 30 gün boyunca Çöp Kutusu’ndan geri yüklenebilir.';
export const UNPUBLISH_CONFIRM_TEXT = 'İçerik siteden kalkar, taslak olarak kalır.';
export const PUBLISH_DENIED_HINT = 'Yayınlamak için Editör yetkisi gerekir — değişiklikleriniz taslakta.';

type Outcome = { ok: boolean; error?: string };
type ConfirmKind = 'discard' | 'delete' | 'unpublish';

/**
 * Editor page frame: sticky frosted SaveBar (back, title, status, autosave
 * state + Tekrar dene, Geçmiş / Planla links, [extra actions], Önizle,
 * Çoğalt, Taslağı at, Yayından kaldır, Çöpe taşı, Yayınla — or "İncelemeye
 * gönder" for roles that cannot publish) + edit-lock / review banners +
 * content column + optional aside. Actions the signed-in role lacks are
 * hidden (the server re-checks every one).
 * - Önizle opens /admin/api/preview: Next draft mode + the public page with
 *   the draft (slug types resolve the current draft slug on the server).
 * - Çoğalt (aiWork, photographer, productionProject, seoOverride): new draft
 *   copy " (kopya)" with a free slug, then opens its editor.
 * - Edit lock: heartbeat ≤ 1 per 90 s while visible; "X bu içeriği
 *   düzenliyor" + Devral. Never blocks saving.
 * Shortcuts: Ctrl/Cmd+S saves now, Ctrl/Cmd+Enter publishes.
 */
export function EditorLayout<T extends Record<string, unknown>>({
  editor,
  title,
  backHref,
  backLabel = 'Listeye dön',
  previewHref,
  onDelete,
  deleteLabel = 'Çöpe taşı',
  deleteDescription = TRASH_CONFIRM_TEXT,
  onUnpublish,
  docRef,
  caps,
  onDiscarded,
  publishProblems = [],
  extraActions,
  children,
  aside,
}: {
  editor: DocumentEditor<T>;
  title: string;
  backHref: string;
  backLabel?: string;
  previewHref?: string | null;
  /** Moves the document to the trash (label 'Çöpe taşı'). */
  onDelete?: () => Promise<Outcome>;
  deleteLabel?: string;
  deleteDescription?: string;
  /** Takes the published document offline, keeping it as a draft. Shown only while published. */
  onUnpublish?: () => Promise<Outcome>;
  /** Enables the 'Geçmiş' (revisions) and 'Planla' (schedule) links once the document exists. */
  docRef?: { id: string; type: string };
  /** Capabilities behind each action (defaults: content.publish / content.trash / content.unpublish). */
  caps?: { publish?: Capability; trash?: Capability; unpublish?: Capability };
  /** Called after "Taslağı at" removed a draft-only document (nothing left). */
  onDiscarded?: () => void;
  /** Client-side checks that disable Yayınla (server re-validates). */
  publishProblems?: string[];
  /** Extra toolbar actions, rendered before Önizle (e.g. the share-link button). */
  extraActions?: ReactNode;
  children: ReactNode;
  aside?: ReactNode;
}) {
  const toast = useToast();
  const user = useAdminUser();
  const router = useRouter();
  const [confirm, setConfirm] = useState<ConfirmKind | null>(null);
  const [busy, setBusy] = useState(false);
  const [duplicating, setDuplicating] = useState(false);
  const e = editor as unknown as DocumentEditor<Record<string, unknown>>;
  const presence = useEditorPresence(docRef, editor.exists && Boolean(docRef));

  const mayPublish = user.can(caps?.publish ?? 'content.publish');
  const mayTrash = Boolean(onDelete) && user.can(caps?.trash ?? 'content.trash');
  const mayUnpublish = Boolean(onUnpublish) && user.can(caps?.unpublish ?? 'content.unpublish');
  const canPublish =
    editor.exists && publishProblems.length === 0 && !editor.publishing && (editor.status !== 'published' || editor.saveState === 'dirty');
  // Only a draft on top of a published version can be discarded. A draft-only
  // document is the whole record: it leaves through "Çöpe taşı" (30-day trash,
  // activity log, content.trash), never through a hard delete.
  const canDiscard = editor.exists && editor.status !== 'published' && editor.status !== 'draft';
  const showUnpublish = mayUnpublish && editor.exists && editor.status !== 'draft';
  const historyHref = docRef && editor.exists && user.can('revisions.view') ? adminRevisionsHref(docRef.id, docRef.type) : null;
  const scheduleHref =
    docRef && editor.exists && SCHEDULABLE_TYPES.has(docRef.type) && user.can('schedule.manage')
      ? adminScheduleHref(docRef.id, docRef.type)
      : null;
  // Draft preview: by id for slug types once the document exists, else the module's own previewHref.
  const previewUrl = previewRouteHref({ docRef: editor.exists ? docRef : null, previewHref });
  const mayDuplicate =
    Boolean(docRef) &&
    isDuplicateType(docRef?.type) &&
    editor.exists &&
    user.can('content.create') &&
    (docRef?.type !== 'seoOverride' || user.can('seo.edit'));
  const reviewable = Boolean(docRef) && isReviewDocType(docRef?.type);
  const nothingToReview = !editor.exists || (editor.status === 'published' && editor.saveState !== 'dirty');

  const save = async () => {
    const ok = await editor.flush();
    if (ok) toast.success('Taslak kaydedildi.');
  };
  const publish = async () => {
    if (!mayPublish) {
      toast.error(PUBLISH_DENIED_HINT);
      return;
    }
    if (publishProblems.length) {
      toast.error(publishProblems[0]);
      return;
    }
    const ok = await editor.publishNow();
    if (ok) {
      presence.setReview(null); // publishDocument clears the request on the server.
      toast.success('Yayınlandı — site birkaç saniye içinde güncellenir.');
    }
  };

  /** Pending edits are saved before the preview opens (the tab is opened first so popup blockers allow it). */
  const openPreview = (ev: MouseEvent<HTMLAnchorElement>) => {
    if (!previewUrl) return;
    if (editor.saveState !== 'dirty' && editor.saveState !== 'saving' && editor.saveState !== 'error') return;
    ev.preventDefault();
    const win = window.open('', '_blank');
    if (win) win.opener = null;
    void editor.flush().then(() => {
      if (win) win.location.href = previewUrl;
      else window.open(previewUrl, '_blank', 'noopener');
    });
  };

  const duplicate = async () => {
    if (!docRef) return;
    setDuplicating(true);
    try {
      if (!(await editor.flush())) {
        toast.error('Önce taslak kaydedilmeli — kaydetme hatasını giderip tekrar deneyin.');
        return;
      }
      const res = await duplicateDocumentAction(docRef.id, docRef.type);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success('Kopya oluşturuldu — taslak olarak açılıyor.');
      router.push(res.data.href);
    } catch {
      toast.error('Çoğaltılamadı. Bağlantıyı kontrol edip tekrar deneyin.');
    } finally {
      setDuplicating(false);
    }
  };

  useShortcut('mod+s', () => void save());
  useShortcut('mod+enter', () => void publish());

  const runConfirm = async () => {
    setBusy(true);
    try {
      if (confirm === 'discard') {
        const res = await editor.discardNow();
        if (!res.ok) toast.error(res.error ?? 'Taslak atılamadı.');
        else {
          presence.setReview(null); // discardDraft clears the request on the server.
          if (res.values === null) onDiscarded?.();
          else toast.success('Taslak atıldı, yayındaki sürüme dönüldü.');
        }
      } else if (confirm === 'delete' && onDelete) {
        if (!(await editor.flush())) return;
        const res = await onDelete();
        if (!res.ok) toast.error(res.error ?? 'Çöpe taşınamadı.');
      } else if (confirm === 'unpublish' && onUnpublish) {
        if (!(await editor.flush())) return;
        const res = await onUnpublish();
        if (!res.ok) toast.error(res.error ?? 'Yayından kaldırılamadı.');
        else {
          editor.setStatus('draft');
          toast.success('Yayından kaldırıldı — içerik taslak olarak duruyor.');
        }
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
            {historyHref ? (
              <Link href={historyHref} className="a-link">
                Geçmiş
              </Link>
            ) : null}
            {scheduleHref ? (
              <Link href={scheduleHref} className="a-link">
                Planla
              </Link>
            ) : null}
          </p>
        </div>
        <div className="a-savebar__actions">
          {/* ── Extra actions slot: integrations render here, before Önizle. ── */}
          {extraActions ? <span className="a-edx-extra">{extraActions}</span> : null}
          {/* Hides itself without preview.share and for types that have no preview route. */}
          {docRef && editor.exists ? <ShareLinkButton docRef={docRef} /> : null}
          {previewUrl ? (
            <a
              href={previewUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="a-btn a-btn--ghost a-btn--sm"
              title="Taslağı sitede önizle (yeni sekme)"
              onClick={openPreview}
            >
              <Icon name="external" />
              Önizle
            </a>
          ) : null}
          {mayDuplicate ? (
            <Button variant="ghost" size="sm" onClick={() => void duplicate()} disabled={duplicating}>
              {duplicating ? 'Çoğaltılıyor…' : 'Çoğalt'}
            </Button>
          ) : null}
          {canDiscard ? (
            <Button variant="ghost" size="sm" onClick={() => setConfirm('discard')}>
              Taslağı at
            </Button>
          ) : null}
          {showUnpublish ? (
            <Button variant="ghost" size="sm" onClick={() => setConfirm('unpublish')}>
              Yayından kaldır
            </Button>
          ) : null}
          {mayTrash && editor.exists ? (
            <Button variant="ghost" size="sm" icon="trash" iconOnly label={deleteLabel} onClick={() => setConfirm('delete')} />
          ) : null}
          {mayPublish ? (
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
          ) : reviewable && docRef ? (
            <ReviewRequestButton
              docRef={docRef}
              disabled={nothingToReview}
              pending={Boolean(presence.review)}
              flush={editor.flush}
              onSent={presence.setReview}
            />
          ) : (
            <span className="a-hint a-savebar__hint">{PUBLISH_DENIED_HINT}</span>
          )}
        </div>
      </div>

      {presence.holder ? (
        <LockBanner holder={presence.holder} onTakeOver={() => void presence.takeOver()} busy={presence.takingOver} />
      ) : null}
      {presence.review && docRef ? (
        <ReviewBanner
          review={presence.review}
          docRef={docRef}
          canResolve={mayPublish}
          onDismissed={() => presence.setReview(null)}
        />
      ) : null}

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
        title={confirm === 'delete' ? 'Çöpe taşınsın mı?' : confirm === 'unpublish' ? 'Yayından kaldırılsın mı?' : 'Taslak atılsın mı?'}
        confirmLabel={confirm === 'delete' ? 'Çöpe taşı' : confirm === 'unpublish' ? 'Yayından kaldır' : 'Taslağı at'}
        busy={busy}
        onCancel={() => setConfirm(null)}
        onConfirm={() => void runConfirm()}
      >
        {confirm === 'delete'
          ? deleteDescription
          : confirm === 'unpublish'
            ? UNPUBLISH_CONFIRM_TEXT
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
