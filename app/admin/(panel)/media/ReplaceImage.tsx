'use client';

import { useRouter } from 'next/navigation';
import { useId, useRef, useState } from 'react';

import type { ReplacePlan } from '@/lib/admin/media.shared';

import { Button } from '../../_ui/Button';
import { ConfirmDialog } from '../../_ui/ConfirmDialog';
import { useToast } from '../../_ui/Toast';
import { rejectReason, uploadImageFile, type UploadedAsset } from '../../_ui/upload';
import { planReplaceMediaAction, replaceMediaAction } from './actions';

/**
 * "Görseli değiştir": upload a new file, show how many documents use the old
 * one, then re-point them all (published + drafts) after a confirm.
 */
export function ReplaceImage({ assetId, uses }: { assetId: string; uses: number }) {
  const router = useRouter();
  const toast = useToast();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [pending, setPending] = useState<{ asset: UploadedAsset; plan: ReplacePlan } | null>(null);
  const [busy, setBusy] = useState(false);

  async function onFile(file: File | undefined) {
    if (!file) return;
    const reason = rejectReason(file);
    if (reason) {
      toast.error(reason);
      return;
    }
    setProgress(0);
    try {
      const asset = await uploadImageFile(file, setProgress);
      const res = await planReplaceMediaAction(assetId, asset.assetId);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setPending({ asset, plan: res.data });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Yüklenemedi.');
    } finally {
      setProgress(null);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  async function confirm() {
    if (!pending) return;
    setBusy(true);
    try {
      const res = await replaceMediaAction(assetId, pending.asset.assetId, pending.plan.docs);
      if (!res.ok) {
        toast.error(res.error);
        setPending(null);
        return;
      }
      toast.success(`Görsel ${res.data.items} içerikte değiştirildi.`);
      setPending(null);
      router.push(`/admin/media/${encodeURIComponent(pending.asset.assetId)}`);
    } catch {
      toast.error('Değiştirilemedi. Bağlantıyı kontrol edip tekrar deneyin.');
    } finally {
      setBusy(false);
    }
  }

  const uploading = progress !== null;
  return (
    <section className="a-media-section" aria-labelledby={`${inputId}-title`}>
      <h2 id={`${inputId}-title`} className="a-h2">
        Görseli değiştir
      </h2>
      {uses === 0 ? (
        <p className="a-muted">Bu görsel hiçbir içerikte kullanılmıyor; değiştirilecek bir kullanım yok.</p>
      ) : (
        <>
          <p className="a-muted">
            Yeni bir dosya yükleyin; bu görselin kullanıldığı {uses} içerikteki (yayındaki ve taslak) tüm kullanımlar yeni
            görsele taşınır. Eski görsel kütüphanede kalır.
          </p>
          <div className="a-media-replace">
            {/* Hidden file input; the button opens it so keyboard users get a real focus target. */}
            <input
              ref={inputRef}
              id={inputId}
              className="a-media-replace__input"
              type="file"
              accept="image/*"
              tabIndex={-1}
              aria-hidden="true"
              disabled={uploading || busy}
              onChange={(e) => void onFile(e.currentTarget.files?.[0])}
            />
            <Button variant="secondary" disabled={uploading || busy} onClick={() => inputRef.current?.click()}>
              {uploading ? 'Yükleniyor…' : 'Yeni dosya seç'}
            </Button>
            {uploading ? (
              <progress className="a-media-replace__progress" max={1} value={progress ?? 0} aria-label="Yükleme ilerlemesi" />
            ) : null}
          </div>
        </>
      )}
      <ConfirmDialog
        open={pending !== null}
        title="Görsel değiştirilsin mi?"
        confirmLabel="Değiştir"
        tone="primary"
        busy={busy}
        onConfirm={() => void confirm()}
        onCancel={() => setPending(null)}
      >
        {pending
          ? `${pending.plan.items} içerikte (${pending.plan.docs} belge, ${pending.plan.refs} kullanım) eski görsel yenisiyle değiştirilecek. Vazgeçerseniz yüklenen dosya kütüphanede kullanılmayan görsel olarak kalır.`
          : null}
      </ConfirmDialog>
    </section>
  );
}
