'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import { formatBytes, type TransferSummary } from '@/lib/transfer/shared';

import { deleteTransferAction } from './actions';

const day = (iso: string) => new Date(iso).toLocaleDateString('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'short' });

/** Live transfers: copy the link again, or close it before its last day. */
export function SentList({ transfers, showSender }: { transfers: TransferSummary[] | null; showSender: boolean }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState('');
  const [copied, setCopied] = useState('');
  const [error, setError] = useState('');
  const [busy, startBusy] = useTransition();

  if (!transfers) {
    return (
      <div className="tx-scroll">
        <p className="contact-form-error">Liste yüklenemedi. Sayfayı yenileyin.</p>
      </div>
    );
  }

  const copy = async (t: TransferSummary) => {
    if (!t.link) return;
    try {
      await navigator.clipboard.writeText(t.link);
      setCopied(t.id);
      setError('');
    } catch {
      setError('Bağlantı kopyalanamadı. “Aç” ile açıp adres çubuğundan alın.');
    }
  };

  const remove = (id: string) =>
    startBusy(async () => {
      const res = await deleteTransferAction(id);
      setConfirming('');
      setError(res.ok ? '' : res.error);
      router.refresh();
    });

  return (
    <div className="tx-scroll">
      <h1 className="sr-only">Gönderilen transferler</h1>
      {error ? (
        <p className="contact-form-error" role="alert">
          {error}
        </p>
      ) : null}
      {transfers.length === 0 ? <p className="tx-text">Açık transfer yok. Süresi dolanlar kendiliğinden silinir.</p> : null}
      <ul className="tx-sent">
        {transfers.map((t) => (
          <li key={t.id}>
            <p className="tx-sent__title">{t.title}</p>
            <p className="tx-hint">
              {t.fileCount} dosya, {formatBytes(t.totalSize)}, {t.downloads} indirme
              {t.hasPassword ? ', şifreli' : ''}
            </p>
            <p className="tx-hint">
              Son gün {day(t.expiresAt)}
              {showSender ? `, ${t.createdBy}` : ''}
            </p>
            <div className="tx-sent__actions">
              {confirming === t.id ? (
                <>
                  <button type="button" className="tx-textbtn tx-textbtn--danger" disabled={busy} onClick={() => remove(t.id)}>
                    {busy ? 'Siliniyor' : 'Evet, sil'}
                  </button>
                  <button type="button" className="tx-textbtn" disabled={busy} onClick={() => setConfirming('')}>
                    Vazgeç
                  </button>
                </>
              ) : (
                <>
                  {t.link ? (
                    <>
                      <button type="button" className="tx-textbtn" onClick={() => copy(t)}>
                        {copied === t.id ? 'Kopyalandı' : 'Bağlantıyı kopyala'}
                      </button>
                      <a className="tx-textbtn" href={t.link} target="_blank" rel="noopener noreferrer">
                        Aç
                      </a>
                    </>
                  ) : null}
                  <button type="button" className="tx-textbtn" aria-label={`${t.title} transferini sil`} onClick={() => setConfirming(t.id)}>
                    Sil
                  </button>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
