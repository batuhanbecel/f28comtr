'use client';

import { useEffect, useRef, useState } from 'react';

import { REVIEW_NOTE_MAX, type ReviewRequest } from '@/lib/admin/review.shared';

import { dismissReviewAction, requestReviewAction } from '../_lib/editorActions';
import { Button } from './Button';
import { TextArea } from './Field';
import { Icon } from './Icon';
import { RelativeTime } from './RelativeTime';
import { useToast } from './Toast';

/**
 * "İncelemeye gönder" for roles that cannot publish: saves pending edits,
 * then opens a dialog with an optional note for the editor.
 */
export function ReviewRequestButton({
  docRef,
  disabled,
  pending,
  flush,
  onSent,
}: {
  docRef: { id: string; type: string };
  disabled?: boolean;
  /** A request is already open (the button re-sends with a new note). */
  pending?: boolean;
  /** Saves pending edits first; false aborts. */
  flush: () => Promise<boolean>;
  onSent: (review: ReviewRequest) => void;
}) {
  const toast = useToast();
  const ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const send = async () => {
    setBusy(true);
    try {
      if (!(await flush())) {
        toast.error('Önce taslak kaydedilmeli — kaydetme hatasını giderip tekrar deneyin.');
        return;
      }
      const res = await requestReviewAction(docRef.id, docRef.type, note);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      onSent(res.data);
      setOpen(false);
      setNote('');
      toast.success('İncelemeye gönderildi — bir editör kontrol edip yayınlayacak.');
    } catch {
      toast.error('Gönderilemedi. Bağlantıyı kontrol edip tekrar deneyin.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button variant="primary" size="sm" onClick={() => setOpen(true)} disabled={disabled}>
        {pending ? 'Yeniden gönder' : 'İncelemeye gönder'}
      </Button>
      <dialog
        ref={ref}
        className="a-dialog"
        aria-labelledby="a-review-title"
        onCancel={(e) => {
          e.preventDefault();
          if (!busy) setOpen(false);
        }}
      >
        <h2 id="a-review-title" className="a-h2">
          İncelemeye gönderilsin mi?
        </h2>
        <p className="a-muted a-dialog__body">
          Taslak kaydedilir ve Editörler “İnceleme bekleyenler” listesinde görür. Yayınlandığında ya da taslak atıldığında istek
          kapanır.
        </p>
        <TextArea
          label="Not (isteğe bağlı)"
          hint="Editöre neyi kontrol etmesi gerektiğini yazın."
          value={note}
          onChange={setNote}
          rows={3}
          maxLength={REVIEW_NOTE_MAX}
        />
        <div className="a-dialog__actions">
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={busy} autoFocus>
            Vazgeç
          </Button>
          <Button variant="primary" onClick={() => void send()} disabled={busy}>
            {busy ? 'Gönderiliyor…' : 'Gönder'}
          </Button>
        </div>
      </dialog>
    </>
  );
}

/**
 * Open review request above the editor. Editors+ see who asked and the note
 * (+ "İncelemeyi kapat"); the requesting author sees that it is waiting.
 */
export function ReviewBanner({
  review,
  docRef,
  canResolve,
  onDismissed,
}: {
  review: ReviewRequest;
  docRef: { id: string; type: string };
  /** The signed-in role can publish (and so close the request). */
  canResolve: boolean;
  onDismissed: () => void;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  const dismiss = async () => {
    setBusy(true);
    try {
      const res = await dismissReviewAction(docRef.id, docRef.type);
      if (!res.ok) toast.error(res.error);
      else {
        onDismissed();
        toast.success('İnceleme isteği kapatıldı.');
      }
    } catch {
      toast.error('İşlem tamamlanamadı.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="a-banner a-edx-banner a-edx-banner--review" role="status">
      <Icon name="alert" size={16} />
      <p className="a-edx-banner__text">
        <strong>{canResolve ? `${review.name} inceleme istedi` : 'İncelemeye gönderildi'}</strong>{' '}
        <span className="a-faint">
          · <RelativeTime iso={review.at} />
        </span>
        {review.note ? <span className="a-edx-banner__note">“{review.note}”</span> : null}
        <span className="a-edx-banner__hint">
          {canResolve
            ? 'Yayınladığınızda ya da taslağı attığınızda istek kendiliğinden kapanır.'
            : 'Bir editör yayınlayana kadar değişiklikler taslakta kalır; düzenlemeye devam edebilirsiniz.'}
        </span>
      </p>
      {canResolve ? (
        <Button size="sm" variant="ghost" onClick={() => void dismiss()} disabled={busy}>
          {busy ? 'Kapatılıyor…' : 'İncelemeyi kapat'}
        </Button>
      ) : null}
    </div>
  );
}
