'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';

import {
  isShareType,
  SHARE_DEFAULT_DAYS,
  SHARE_EXPIRY_OPTIONS,
  SHARE_STATUS_LABELS,
  type ShareLinkPublic,
} from '@/lib/admin/share.shared';

import { createShareLinkAction, listShareLinksAction, revokeShareLinkAction } from '../_lib/shareActions';
import { useAdminUser } from './AdminUserContext';
import { Button } from './Button';
import { ConfirmDialog } from './ConfirmDialog';
import { SelectField } from './Field';
import { formatAbsolute, RelativeTime } from './RelativeTime';
import { useToast } from './Toast';
import './shareLink.css';

type DayValue = `${(typeof SHARE_EXPIRY_OPTIONS)[number]}`;
const DAY_OPTIONS = SHARE_EXPIRY_OPTIONS.map((d) => ({ value: String(d) as DayValue, label: `${d} gün` }));

/**
 * "Önizleme paylaş": creates, copies and revokes no-login preview links
 * (/preview/<token>) for one aiWork / productionProject / photographer.
 * The viewer sees only this document's draft. The full URL is shown once,
 * right after creation — only its hash is stored. Needs `preview.share`.
 */
export function ShareLinkButton({ docRef }: { docRef: { id: string; type: string } }) {
  const { can } = useAdminUser();
  const toast = useToast();
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const urlRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [links, setLinks] = useState<ShareLinkPublic[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [days, setDays] = useState<DayValue>(String(SHARE_DEFAULT_DAYS) as DayValue);
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<{ url: string; expiresAt: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<ShareLinkPublic | null>(null);
  const [revoking, setRevoking] = useState(false);

  const allowed = can('preview.share') && isShareType(docRef.type);
  const { id, type } = docRef;

  const load = useCallback(async () => {
    setLoadError(null);
    const r = await listShareLinksAction({ id, type });
    if (r.ok) setLinks(r.links);
    else setLoadError(r.error);
  }, [id, type]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  if (!allowed) return null;

  const openDialog = () => {
    setOpen(true);
    void load();
  };

  const close = () => {
    if (creating || revoking) return;
    setOpen(false);
    // The token is never shown again once the dialog closes.
    setCreated(null);
    setCopied(false);
  };

  const create = async () => {
    setCreating(true);
    try {
      const r = await createShareLinkAction({ id, type }, Number(days));
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      setCreated({ url: `${window.location.origin}${r.path}`, expiresAt: r.link.expiresAt });
      setCopied(false);
      setLinks((list) => [r.link, ...(list ?? [])]);
    } finally {
      setCreating(false);
    }
  };

  const copy = async () => {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.url);
      setCopied(true);
      toast.success('Bağlantı kopyalandı.');
    } catch {
      // Clipboard blocked (permissions / insecure context): select the text for Ctrl+C.
      urlRef.current?.focus();
      urlRef.current?.select();
      toast.show('Kopyalanamadı; bağlantı seçildi, Ctrl+C ile kopyalayın.', { tone: 'info' });
    }
  };

  const revoke = async () => {
    if (!revokeTarget) return;
    setRevoking(true);
    try {
      const r = await revokeShareLinkAction(revokeTarget.id);
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      toast.success('Bağlantı iptal edildi; artık açılmaz.');
      setLinks((list) =>
        (list ?? []).map((l) => (l.id === revokeTarget.id ? { ...l, status: 'revoked', revokedAt: new Date().toISOString() } : l)),
      );
    } finally {
      setRevoking(false);
      setRevokeTarget(null);
    }
  };

  const activeCount = links?.filter((l) => l.status === 'active').length ?? 0;

  return (
    <>
      <Button variant="ghost" size="sm" icon="eye" onClick={openDialog} aria-haspopup="dialog">
        Önizleme paylaş
      </Button>

      <dialog
        ref={dialogRef}
        className="a-dialog sl-dialog"
        aria-labelledby={titleId}
        onCancel={(e) => {
          e.preventDefault();
          close();
        }}
      >
        <h2 id={titleId} className="a-h2">
          Önizleme bağlantısı
        </h2>
        <p className="a-muted sl-intro">
          Bağlantıyı alan herkes giriş yapmadan bu içeriğin <strong>taslağını</strong> görebilir — yalnızca bu içeriği,
          sitenin geri kalanını değil. Süresi dolunca ya da iptal edilince açılmaz.
        </p>

        {created ? (
          <div className="sl-created" role="status">
            <label className="a-label" htmlFor={`${titleId}-url`}>
              Yeni bağlantı
            </label>
            <div className="a-inputgroup sl-url">
              <input
                id={`${titleId}-url`}
                ref={urlRef}
                className="a-input a-mono"
                value={created.url}
                readOnly
                onFocus={(e) => e.currentTarget.select()}
              />
              <Button variant="primary" icon={copied ? 'check' : undefined} onClick={() => void copy()}>
                {copied ? 'Kopyalandı' : 'Kopyala'}
              </Button>
            </div>
            <p className="a-hint">
              Bu bağlantı yalnızca şimdi gösterilir; kaybederseniz yeni bir tane oluşturun. Son geçerlilik:{' '}
              {formatAbsolute(created.expiresAt)}.
            </p>
          </div>
        ) : null}

        <div className="sl-create">
          <SelectField label="Geçerlilik süresi" value={days} onChange={setDays} options={DAY_OPTIONS} layout="segmented" />
          <Button variant={created ? 'secondary' : 'primary'} onClick={() => void create()} disabled={creating}>
            {creating ? 'Oluşturuluyor…' : 'Bağlantı oluştur'}
          </Button>
        </div>

        <section className="sl-links" aria-labelledby={`${titleId}-list`}>
          <p id={`${titleId}-list`} className="a-eyebrow">
            Bağlantılar <span className="a-mono">{activeCount}</span> etkin
          </p>
          {loadError ? (
            <p className="a-error" role="alert">
              {loadError}{' '}
              <button type="button" className="a-link" onClick={() => void load()}>
                Tekrar dene
              </button>
            </p>
          ) : links === null ? (
            <p className="a-muted">Yükleniyor…</p>
          ) : links.length === 0 ? (
            <p className="a-muted">Henüz bağlantı yok.</p>
          ) : (
            <ul className="sl-list">
              {links.map((link) => (
                <li key={link.id} className={`sl-item sl-item--${link.status}`}>
                  <span className="sl-item__main">
                    <span className={`sl-status sl-status--${link.status}`}>{SHARE_STATUS_LABELS[link.status]}</span>
                    <span className="a-muted">
                      {link.status === 'revoked' ? 'İptal' : link.status === 'expired' ? 'Bitti' : 'Bitiş'}:{' '}
                      {formatAbsolute(link.status === 'revoked' && link.revokedAt ? link.revokedAt : link.expiresAt)}
                    </span>
                    <span className="a-faint">
                      {link.createdBy.name || 'Bilinmeyen'} · <RelativeTime iso={link.createdAt} />
                    </span>
                  </span>
                  {link.status === 'active' ? (
                    <Button variant="ghost" onClick={() => setRevokeTarget(link)} className="sl-revoke">
                      İptal et
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="a-dialog__actions">
          <Button variant="ghost" onClick={close} disabled={creating || revoking}>
            Kapat
          </Button>
        </div>

        <ConfirmDialog
          open={revokeTarget !== null}
          title="Bağlantı iptal edilsin mi?"
          confirmLabel="İptal et"
          cancelLabel="Vazgeç"
          busy={revoking}
          onConfirm={() => void revoke()}
          onCancel={() => setRevokeTarget(null)}
        >
          Bağlantıyı alan kişi içeriği artık göremez. Bu işlem geri alınamaz; gerekirse yeni bağlantı oluşturun.
        </ConfirmDialog>
      </dialog>
    </>
  );
}
