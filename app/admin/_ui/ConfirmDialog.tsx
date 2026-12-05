'use client';

import { useEffect, useRef, type ReactNode } from 'react';

import { Button } from './Button';

/** Modal confirm built on <dialog> (native focus containment + Esc). */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel = 'Onayla',
  cancelLabel = 'Vazgeç',
  tone = 'danger',
  busy,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  children?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="a-dialog"
      aria-labelledby="a-confirm-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onCancel();
      }}
    >
      <h2 id="a-confirm-title" className="a-h2">
        {title}
      </h2>
      {children ? <div className="a-muted a-dialog__body">{children}</div> : null}
      <div className="a-dialog__actions">
        <Button variant="ghost" onClick={onCancel} disabled={busy} autoFocus>
          {cancelLabel}
        </Button>
        <Button variant={tone} onClick={onConfirm} disabled={busy}>
          {busy ? 'Bekleyin…' : confirmLabel}
        </Button>
      </div>
    </dialog>
  );
}
