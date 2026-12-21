'use client';

import { useRouter } from 'next/navigation';
import { useId, useState } from 'react';

import { accountLabel } from '@/lib/admin/social.shared';

import { Button } from '../../../_ui/Button';
import { ConfirmDialog } from '../../../_ui/ConfirmDialog';
import { EmptyState } from '../../../_ui/EmptyState';
import { useToast } from '../../../_ui/Toast';
import type { AccountWithDays } from '../accountDays';
import { TokenGuide } from './TokenGuide';
import { addAccountAction, removeAccountAction, replaceTokenAction } from './actions';

type Row = AccountWithDays;

/** Password-style token box: the value is never shown back or kept after submit. */
function TokenInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div className="a-field">
      <div className="a-field__row">
        <label className="a-label" htmlFor={id}>
          {label}
        </label>
      </div>
      <input
        id={id}
        type="password"
        className="a-input a-mono"
        autoComplete="off"
        spellCheck={false}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="IGAA…"
      />
      <p className="a-hint">Nereden alınacağı yukarıdaki “Anahtar nereden alınır?” adımlarında.</p>
    </div>
  );
}

export function AccountsManager({ accounts }: { accounts: Row[] }) {
  const router = useRouter();
  const toast = useToast();
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [replacing, setReplacing] = useState<string | null>(null);
  const [replaceToken, setReplaceToken] = useState('');
  const [removing, setRemoving] = useState<Row | null>(null);

  const add = async () => {
    setBusy('add');
    const res = await addAccountAction(token);
    setBusy(null);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    setToken('');
    toast.success(`${accountLabel(res.data)} bağlandı`);
    router.refresh();
  };

  const replace = async (id: string) => {
    setBusy(id);
    const res = await replaceTokenAction(id, replaceToken);
    setBusy(null);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    setReplacing(null);
    setReplaceToken('');
    toast.success('Anahtar yenilendi');
    router.refresh();
  };

  const remove = async () => {
    if (!removing) return;
    setBusy('remove');
    const res = await removeAccountAction(removing.id);
    setBusy(null);
    setRemoving(null);
    if (res.ok) toast.success('Hesap kaldırıldı');
    else toast.error(res.error);
    router.refresh();
  };

  return (
    <>
      {accounts.length ? (
        <ul className="soc-accounts">
          {accounts.map((a) => (
            <li key={a.id} className="soc-accounts__row">
              <div className="soc-accounts__main">
                <strong>{accountLabel(a)}</strong>
                <span className={a.lastError || (a.daysLeft ?? 1) <= 0 ? 'soc-error' : 'a-muted'}>
                  {a.lastError
                    ? `Anahtar yenilenemedi: ${a.lastError}`
                    : typeof a.daysLeft === 'number'
                      ? a.daysLeft <= 0
                        ? 'Anahtarın süresi doldu.'
                        : `Anahtar ${a.daysLeft} gün geçerli · otomatik yenilenir`
                      : 'Süre bilinmiyor'}
                </span>
              </div>
              <div className="soc-row">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setReplacing(replacing === a.id ? null : a.id);
                    setReplaceToken('');
                  }}
                >
                  Anahtarı yenile
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setRemoving(a)}>
                  Kaldır
                </Button>
              </div>
              {replacing === a.id ? (
                <div className="soc-accounts__replace">
                  <TokenInput label={`${accountLabel(a)} için yeni anahtar`} value={replaceToken} onChange={setReplaceToken} />
                  <div className="soc-row">
                    <Button variant="primary" onClick={() => void replace(a.id)} disabled={!replaceToken.trim() || busy !== null}>
                      {busy === a.id ? 'Kontrol ediliyor…' : 'Kaydet'}
                    </Button>
                  </div>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState title="Bağlı hesap yok">İlk hesabı aşağıdan ekleyin.</EmptyState>
      )}

      <section className="a-esection soc-addaccount" aria-labelledby="soc-add-title">
        <h2 id="soc-add-title" className="a-esection__title">
          Hesap ekle
        </h2>
        <TokenGuide defaultOpen={accounts.length === 0} />
        <TokenInput label="Erişim anahtarı" value={token} onChange={setToken} />
        <div className="soc-row">
          <Button variant="primary" onClick={() => void add()} disabled={!token.trim() || busy !== null}>
            {busy === 'add' ? 'Kontrol ediliyor…' : 'Hesabı bağla'}
          </Button>
        </div>
      </section>

      <ConfirmDialog
        open={removing !== null}
        title="Hesap kaldırılsın mı?"
        confirmLabel="Kaldır"
        busy={busy === 'remove'}
        onConfirm={() => void remove()}
        onCancel={() => setRemoving(null)}
      >
        {removing ? `${accountLabel(removing)} panelden kaldırılır; anahtarı silinir. Instagram’daki paylaşımlar etkilenmez.` : null}
      </ConfirmDialog>
    </>
  );
}
