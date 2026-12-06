'use client';

import Link from 'next/link';
import { useState } from 'react';

import { exportFileName, KVKK_MAX, normalizeEmail, STATUS_LABELS, type MessageRow } from '@/lib/admin/messages.shared';

import { Button } from '../../../_ui/Button';
import { ConfirmDialog } from '../../../_ui/ConfirmDialog';
import { TextField } from '../../../_ui/Field';
import { ListTable, type ListColumn } from '../../../_ui/ListTable';
import { formatAbsolute } from '../../../_ui/RelativeTime';
import { useToast } from '../../../_ui/Toast';
import { useAdminUser } from '../../../_ui/useAdminUser';
import { deleteMessagesByEmailAction, exportMessagesByEmailAction, findMessagesByEmailAction } from '../actions';
import { downloadText } from '../download';

/** Find, export (JSON) and delete every message from one e-mail address. */
export function KvkkTool() {
  const toast = useToast();
  const user = useAdminUser();
  const canDelete = user.can('messages.delete');
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [found, setFound] = useState<{ email: string; rows: MessageRow[] } | null>(null);
  const [busy, setBusy] = useState<'find' | 'export' | 'delete' | null>(null);
  const [confirming, setConfirming] = useState(false);

  const find = async () => {
    const email = normalizeEmail(input);
    if (!email) {
      setError('Geçerli bir e-posta adresi girin.');
      return;
    }
    setError(undefined);
    setBusy('find');
    try {
      const res = await findMessagesByEmailAction(email);
      if (res.ok) setFound({ email, rows: res.data });
      else toast.error(res.error);
    } catch {
      toast.error('Aranamadı. Bağlantıyı kontrol edip tekrar deneyin.');
    } finally {
      setBusy(null);
    }
  };

  const exportJson = async () => {
    if (!found) return;
    setBusy('export');
    try {
      const res = await exportMessagesByEmailAction(found.email);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      downloadText(exportFileName('kvkk-mesajlar', 'json'), res.data.json, 'application/json');
      toast.success(`${res.data.count} mesaj JSON olarak indirildi.`);
    } catch {
      toast.error('Dışa aktarılamadı. Bağlantıyı kontrol edip tekrar deneyin.');
    } finally {
      setBusy(null);
    }
  };

  const removeAll = async () => {
    if (!found) return;
    setBusy('delete');
    try {
      const res = await deleteMessagesByEmailAction(found.email, found.rows.length);
      if (!res.ok) {
        toast.error(res.error ?? 'Silinemedi.');
        return;
      }
      toast.success(`${res.count ?? 0} mesaj kalıcı olarak silindi.`);
      // List again: above KVKK_MAX messages one round deletes only the listed ones.
      const again = await findMessagesByEmailAction(found.email).catch(() => null);
      setFound({ email: found.email, rows: again?.ok ? again.data : [] });
    } catch {
      toast.error('Silinemedi. Bağlantıyı kontrol edip tekrar deneyin.');
    } finally {
      setBusy(null);
      setConfirming(false);
    }
  };

  const columns: ListColumn<MessageRow>[] = [
    {
      key: 'subject',
      header: 'Konu',
      render: (r) => (
        <Link className="a-link" href={`/admin/messages/${encodeURIComponent(r.id)}`}>
          {r.subject || '(konu yok)'}
        </Link>
      ),
    },
    { key: 'name', header: 'Ad', width: '12rem', render: (r) => r.name || '—' },
    { key: 'status', header: 'Durum', width: '8rem', render: (r) => STATUS_LABELS[r.status] ?? r.status },
    { key: 'date', header: 'Tarih', width: '10rem', mono: true, render: (r) => (r.receivedAt ? formatAbsolute(r.receivedAt) : '—') },
  ];

  const count = found?.rows.length ?? 0;
  return (
    <section className="msg-kvkk" aria-label="KVKK talebi">
      <form
        className="msg-kvkk__form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) void find();
        }}
      >
        <TextField label="E-posta adresi" type="email" value={input} error={error} onChange={setInput} />
        <Button type="submit" variant="primary" disabled={busy !== null}>
          {busy === 'find' ? 'Aranıyor…' : 'Mesajları bul'}
        </Button>
      </form>

      {found ? (
        <>
          <p className="msg-kvkk__summary" role="status">
            {count === 0
              ? `${found.email} adresine ait mesaj yok.`
              : count >= KVKK_MAX
                ? `${found.email} adresine ait en yeni ${count} mesaj listelendi (çöp dahil); daha fazlası olabilir. Silme bu ${count} mesajı kapsar, kalanlar ardından listelenir. JSON dışa aktarma hepsini içerir.`
                : `${found.email} adresine ait ${count} mesaj bulundu (çöp dahil).`}
          </p>
          {count > 0 ? (
            <>
              <ListTable caption="Bulunan mesajlar" rows={found.rows} columns={columns} getId={(r) => r.id} getLabel={(r) => r.subject} />
              <div className="msg-kvkk__actions">
                <Button variant="secondary" disabled={busy !== null} onClick={() => void exportJson()}>
                  {busy === 'export' ? 'Hazırlanıyor…' : 'JSON olarak indir'}
                </Button>
                {canDelete ? (
                  <Button variant="danger" disabled={busy !== null} onClick={() => setConfirming(true)}>
                    Tümünü kalıcı sil
                  </Button>
                ) : null}
              </div>
            </>
          ) : null}
        </>
      ) : null}

      <ConfirmDialog
        open={confirming}
        title={`${count} mesaj kalıcı olarak silinsin mi?`}
        confirmLabel="Tümünü kalıcı sil"
        busy={busy === 'delete'}
        onConfirm={() => void removeAll()}
        onCancel={() => setConfirming(false)}
      >
        {found ? `${found.email} adresinden gelen tüm mesajlar (çöptekiler dahil) silinir. Geri alınamaz.` : null}
      </ConfirmDialog>
    </section>
  );
}
