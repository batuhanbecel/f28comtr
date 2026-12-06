'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type CSSProperties } from 'react';

import Image from '@/components/Image';
import { formatBytes, META_LIMITS, type MediaDetail } from '@/lib/admin/media.shared';
import { adminHrefFor, TYPE_LABELS } from '@/lib/admin/routes';

import { Button } from '../../_ui/Button';
import { ConfirmDialog } from '../../_ui/ConfirmDialog';
import { TextArea, TextField } from '../../_ui/Field';
import { formatAbsolute } from '../../_ui/RelativeTime';
import { useToast } from '../../_ui/Toast';
import { useAdminUser } from '../../_ui/useAdminUser';
import { deleteMediaAction, updateMediaMetaAction } from './actions';
import { ReplaceImage } from './ReplaceImage';
import './media.css';

const PREVIEW_SIZES = '(max-width: 1023px) 100vw, 60vw';

export function MediaDetailView({ detail }: { detail: MediaDetail }) {
  const { asset, usedBy, inTrash } = detail;
  const toast = useToast();
  const router = useRouter();
  const user = useAdminUser();
  const canEdit = user.can('media.edit');
  const canDelete = user.can('media.delete');
  const canReplace = user.can('media.replace');

  const [saved, setSaved] = useState({
    title: asset.title ?? '',
    altText: asset.altText ?? '',
    description: asset.description ?? '',
  });
  const [form, setForm] = useState(saved);
  const [saving, setSaving] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const dirty = form.title !== saved.title || form.altText !== saved.altText || form.description !== saved.description;

  async function save() {
    setSaving(true);
    try {
      const res = await updateMediaMetaAction(asset.id, form);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      const next = {
        title: res.data.title ?? '',
        altText: res.data.altText ?? '',
        description: res.data.description ?? '',
      };
      setSaved(next);
      setForm(next);
      toast.success('Görsel bilgileri kaydedildi.');
    } catch {
      toast.error('Kaydedilemedi. Bağlantıyı kontrol edip tekrar deneyin.');
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    setDeleting(true);
    try {
      const res = await deleteMediaAction(asset.id);
      if (!res.ok) {
        toast.error(res.error);
        setConfirmOpen(false);
        return;
      }
      toast.success('Görsel silindi.');
      router.push('/admin/media');
    } catch {
      toast.error('Silinemedi. Bağlantıyı kontrol edip tekrar deneyin.');
      setConfirmOpen(false);
    } finally {
      setDeleting(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(asset.url);
      toast.success('Adres kopyalandı.');
    } catch {
      toast.error('Kopyalanamadı. Adresi elle seçip kopyalayın.');
    }
  }

  const blocked = usedBy.length > 0 ? `Bu görsel ${usedBy.length} yerde kullanılıyor; önce oradan kaldırın.` : inTrash > 0
    ? 'Bu görsel Çöp Kutusu’ndaki bir içerikte kayıtlı; önce çöpü boşaltın veya içeriği geri yükleyin.'
    : null;

  return (
    <div className="a-media-detail">
      <div>
        <div className="a-media-preview" style={{ '--ar': asset.width && asset.height ? asset.width / asset.height : 1 } as CSSProperties}>
          <Image src={asset.url} alt={asset.altText || asset.filename} fill sizes={PREVIEW_SIZES} loading="eager" fetchPriority="high" />
        </div>
      </div>

      <div className="a-stack-lg">
        <dl className="a-media-facts a-mono">
          <dt>Dosya adı</dt>
          <dd>{asset.filename}</dd>
          <dt>Ölçü</dt>
          <dd>{asset.width ? `${asset.width} × ${asset.height} px` : '—'}</dd>
          <dt>Boyut</dt>
          <dd>{formatBytes(asset.size)}</dd>
          <dt>Tür</dt>
          <dd>{asset.mimeType || '—'}</dd>
          <dt>Yüklenme</dt>
          <dd>{formatAbsolute(asset.createdAt)}</dd>
        </dl>

        <div className="a-field">
          <label className="a-label" htmlFor="a-media-url">
            Adres
          </label>
          <div className="a-media-url">
            <input id="a-media-url" className="a-input a-mono" readOnly value={asset.url} onFocus={(e) => e.currentTarget.select()} />
            <Button variant="secondary" onClick={() => void copy()}>
              Kopyala
            </Button>
          </div>
        </div>

        <form
          className="a-media-section"
          onSubmit={(e) => {
            e.preventDefault();
            if (canEdit && dirty && !saving) void save();
          }}
        >
          <TextField
            label="Başlık"
            value={form.title}
            maxLength={META_LIMITS.title}
            disabled={!canEdit}
            onChange={(v) => setForm((f) => ({ ...f, title: v }))}
          />
          <TextArea
            label="Alt metin"
            rows={3}
            value={form.altText}
            maxLength={META_LIMITS.altText}
            disabled={!canEdit}
            hint="Varsayılan alt metin. Görselin kullanıldığı yerde girilen alt metin önceliklidir."
            onChange={(v) => setForm((f) => ({ ...f, altText: v }))}
          />
          <TextArea
            label="Açıklama"
            rows={4}
            value={form.description}
            maxLength={META_LIMITS.description}
            disabled={!canEdit}
            onChange={(v) => setForm((f) => ({ ...f, description: v }))}
          />
          {canEdit ? (
            <div>
              <Button type="submit" variant="primary" disabled={!dirty || saving}>
                {saving ? 'Kaydediliyor…' : 'Kaydet'}
              </Button>
            </div>
          ) : (
            <p className="a-hint">Bu görseli düzenleme yetkiniz yok.</p>
          )}
        </form>

        <section className="a-media-section" aria-labelledby="a-media-uses-title">
          <h2 id="a-media-uses-title" className="a-h2">
            Kullanıldığı yerler
          </h2>
          {usedBy.length === 0 ? (
            <p className="a-muted">Bu görsel hiçbir içerikte kullanılmıyor.</p>
          ) : (
            <ul className="a-media-uses">
              {usedBy.map((u) => (
                <li key={u.id}>
                  <Link className="a-link" href={adminHrefFor(u.type, u.id)}>
                    {u.label}
                  </Link>
                  <span className="a-faint a-mono">{TYPE_LABELS[u.type] ?? u.type}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {canReplace ? <ReplaceImage assetId={asset.id} uses={usedBy.length} /> : null}

        {canDelete ? (
          <section className="a-media-danger" aria-labelledby="a-media-danger-title">
            <h2 id="a-media-danger-title" className="a-h2">
              Kalıcı sil
            </h2>
            <p className="a-muted">{blocked ?? 'Görsel Sanity’den kalıcı olarak silinir. Geri alınamaz.'}</p>
            <div>
              <Button variant="danger" disabled={blocked !== null} onClick={() => setConfirmOpen(true)}>
                Kalıcı sil
              </Button>
            </div>
          </section>
        ) : null}
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title="Görsel silinsin mi?"
        confirmLabel="Kalıcı sil"
        busy={deleting}
        onConfirm={() => void remove()}
        onCancel={() => setConfirmOpen(false)}
      >
        {asset.filename} kalıcı olarak silinir. Geri alınamaz.
      </ConfirmDialog>
    </div>
  );
}
