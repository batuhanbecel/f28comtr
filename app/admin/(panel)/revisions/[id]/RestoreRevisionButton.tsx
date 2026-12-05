'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { restoreCapability } from '@/lib/admin/restore.shared';
import type { RevisionSourceRef } from '@/lib/admin/revisions';

import { useAdminUser } from '../../../_ui/AdminUserContext';
import { Button } from '../../../_ui/Button';
import { ConfirmDialog } from '../../../_ui/ConfirmDialog';
import { useToast } from '../../../_ui/Toast';
import { restoreRevisionAction } from './actions';

export function RestoreRevisionButton({
  pid,
  type,
  source,
  editorHref,
  disabled,
  disabledHint,
}: {
  pid: string;
  type: string;
  source: RevisionSourceRef;
  editorHref: string;
  disabled?: boolean;
  disabledHint?: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const { can } = useAdminUser();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!can('revisions.restore') || !can(restoreCapability(type))) {
    return <p className="a-hint">Bu içeriğin sürümlerini geri yükleme yetkiniz yok.</p>;
  }

  const run = async () => {
    setBusy(true);
    try {
      const r = await restoreRevisionAction(pid, type, source);
      if (!r.ok) {
        toast.error(r.error ?? 'Geri yüklenemedi.');
        return;
      }
      const msg = ['Sürüm taslağa yazıldı. Yayınlamak için editörde Yayınla’ya basın.', ...(r.warnings ?? [])].join(' ');
      toast.show(msg, {
        tone: r.warnings?.length ? 'info' : 'success',
        duration: 10_000,
        action: { label: 'Editöre git', onClick: () => router.push(editorHref) },
      });
      router.refresh();
    } finally {
      setBusy(false);
      setOpen(false);
    }
  };

  return (
    <div className="rv-restore">
      <Button variant="primary" onClick={() => setOpen(true)} disabled={disabled || busy}>
        Bu sürümü taslağa geri yükle
      </Button>
      {disabled && disabledHint ? <p className="a-hint">{disabledHint}</p> : null}
      <ConfirmDialog
        open={open}
        title="Bu sürüm taslağa geri yüklensin mi?"
        confirmLabel="Taslağa geri yükle"
        tone="primary"
        busy={busy}
        onConfirm={() => void run()}
        onCancel={() => setOpen(false)}
      >
        Seçili sürüm taslağa yazılır; yayınlamak için editörde Yayınla’ya basın.
      </ConfirmDialog>
    </div>
  );
}
