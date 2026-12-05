'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { LANG_LABELS, PRIVACY_NOTE, replyHref, type MessageDetail, type MessageStatus } from '@/lib/admin/messages.shared';

import { Button } from '../../../_ui/Button';
import { ConfirmDialog } from '../../../_ui/ConfirmDialog';
import { formatAbsolute } from '../../../_ui/RelativeTime';
import { useToast } from '../../../_ui/Toast';
import { useAdminUser } from '../../../_ui/useAdminUser';
import { deleteMessagesAction, markReadAction, setMessageStatusAction } from '../actions';

export function MessageView({ message }: { message: MessageDetail }) {
  const router = useRouter();
  const toast = useToast();
  const user = useAdminUser();
  const canManage = user.can('messages.manage');
  const canDelete = user.can('messages.delete');
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const marked = useRef(false);

  // Mark as read once, from the client: rendering the page has no side effect.
  useEffect(() => {
    if (message.status !== 'unread' || !canManage || marked.current) return;
    marked.current = true;
    void markReadAction(message.id).then((res) => {
      if (res.ok) router.refresh();
    });
  }, [message.id, message.status, canManage, router]);

  const move = async (status: MessageStatus, done: string) => {
    setBusy(true);
    const res = await setMessageStatusAction([message.id], status);
    if (res.ok) {
      toast.success(done);
      router.push('/admin/messages');
      router.refresh();
      return;
    }
    setBusy(false);
    toast.error(res.error ?? 'İşlem yapılamadı.');
  };

  const remove = async () => {
    setBusy(true);
    const res = await deleteMessagesAction([message.id]);
    if (res.ok) {
      toast.success('Kalıcı olarak silindi');
      router.push('/admin/messages?status=trash');
      router.refresh();
      return;
    }
    setBusy(false);
    setConfirming(false);
    toast.error(res.error ?? 'Silinemedi.');
  };

  const inTrash = message.status === 'trash';
  return (
    <article className="msg-detail">
      <p>
        <Link className="a-link" href="/admin/messages">
          ← Mesajlar
        </Link>
      </p>
      <h2 className="a-h2">{message.subject}</h2>
      <dl className="msg-meta">
        <dt>Gönderen</dt>
        <dd>{message.name}</dd>
        <dt>E-posta</dt>
        <dd>{message.email}</dd>
        <dt>Tarih</dt>
        <dd className="a-mono">{message.receivedAt ? formatAbsolute(message.receivedAt) : '—'}</dd>
        {message.lang ? (
          <>
            <dt>Dil</dt>
            <dd>{LANG_LABELS[message.lang] ?? message.lang}</dd>
          </>
        ) : null}
        {!message.emailSent ? (
          <>
            <dt>Bildirim</dt>
            <dd>E-posta gönderilemedi</dd>
          </>
        ) : null}
      </dl>
      {/* Plain text child: React escapes it, nothing is rendered as HTML. */}
      <p className="msg-body">{message.message}</p>
      <div className="msg-actions">
        <a className="a-btn a-btn--primary" href={replyHref(message.email, message.subject)}>
          Yanıtla
        </a>
        {canManage && !inTrash ? (
          <>
            {message.status !== 'archived' ? (
              <Button variant="secondary" disabled={busy} onClick={() => void move('archived', 'Arşivlendi')}>
                Arşivle
              </Button>
            ) : null}
            <Button variant="secondary" disabled={busy} onClick={() => void move('unread', 'Okunmadı olarak işaretlendi')}>
              Okunmadı işaretle
            </Button>
            <Button variant="danger" disabled={busy} onClick={() => void move('trash', 'Çöpe taşındı')}>
              Çöpe taşı
            </Button>
          </>
        ) : null}
        {canManage && inTrash ? (
          <Button variant="secondary" disabled={busy} onClick={() => void move('read', 'Geri alındı')}>
            Geri al
          </Button>
        ) : null}
        {inTrash && canDelete ? (
          <Button variant="danger" disabled={busy} onClick={() => setConfirming(true)}>
            Kalıcı sil
          </Button>
        ) : null}
      </div>
      <p className="msg-note">{PRIVACY_NOTE}</p>
      <ConfirmDialog
        open={confirming}
        title="Mesaj kalıcı olarak silinsin mi?"
        confirmLabel="Kalıcı sil"
        busy={busy}
        onConfirm={() => void remove()}
        onCancel={() => setConfirming(false)}
      >
        Geri alınamaz.
      </ConfirmDialog>
    </article>
  );
}
