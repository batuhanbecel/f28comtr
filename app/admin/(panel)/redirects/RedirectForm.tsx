'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition, type FormEvent } from 'react';

import {
  REDIRECT_NOTE_MAX,
  redirectFormatErrors,
  type RedirectFieldErrors,
  type RedirectInput,
} from '@/lib/redirects.shared';

import { Button, ButtonLink } from '../../_ui/Button';
import { ConfirmDialog } from '../../_ui/ConfirmDialog';
import { SelectField, TextField } from '../../_ui/Field';
import { useToast } from '../../_ui/Toast';
import { saveRedirectAction, trashRedirectsAction } from './actions';

type Kind = 'permanent' | 'temporary';
type State = 'on' | 'off';

const KIND_OPTIONS: { value: Kind; label: string }[] = [
  { value: 'permanent', label: 'Kalıcı (308)' },
  { value: 'temporary', label: 'Geçici (307)' },
];
const STATE_OPTIONS: { value: State; label: string }[] = [
  { value: 'on', label: 'Etkin' },
  { value: 'off', label: 'Devre dışı' },
];

export function RedirectForm({ id, initial }: { id: string | null; initial: RedirectInput }) {
  const router = useRouter();
  const toast = useToast();
  const [value, setValue] = useState<RedirectInput>(initial);
  const [touched, setTouched] = useState<{ from?: boolean; to?: boolean }>({});
  const [serverErrors, setServerErrors] = useState<RedirectFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmTrash, setConfirmTrash] = useState(false);
  const [pending, start] = useTransition();

  const local = redirectFormatErrors(value);
  const errors: RedirectFieldErrors = {
    from: (touched.from ? local.from : undefined) ?? serverErrors.from,
    to: (touched.to ? local.to : undefined) ?? serverErrors.to,
    note: serverErrors.note,
  };

  const patch = (next: Partial<RedirectInput>) => {
    setValue((v) => ({ ...v, ...next }));
    // A server error describes the old value; drop it for the edited field.
    setServerErrors((e) => {
      const copy = { ...e };
      for (const k of Object.keys(next) as (keyof RedirectInput)[]) delete copy[k as keyof RedirectFieldErrors];
      return copy;
    });
    setFormError(null);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched({ from: true, to: true });
    if (local.from || local.to) return;
    start(async () => {
      const res = await saveRedirectAction(id, value);
      if (!res.ok) {
        setServerErrors(res.fields ?? {});
        setFormError(res.fields ? null : res.error);
        return;
      }
      toast.success(res.created ? 'Yönlendirme eklendi. 1 dakika içinde yayına girer.' : 'Kaydedildi. 1 dakika içinde yayına girer.');
      router.push('/admin/redirects');
      router.refresh();
    });
  };

  const trash = () => {
    if (!id) return;
    start(async () => {
      const res = await trashRedirectsAction([id]);
      setConfirmTrash(false);
      if (!res.ok) {
        toast.error(res.failed[0]?.error ?? 'Çöpe taşınamadı.');
        return;
      }
      toast.success('Yönlendirme çöpe taşındı.');
      router.push('/admin/redirects');
      router.refresh();
    });
  };

  return (
    <form className="a-redirects-form" onSubmit={submit} noValidate aria-busy={pending || undefined}>
      <div className="a-redirects-pair">
        <div onBlur={() => setTouched((t) => ({ ...t, from: true }))}>
          <TextField
            label="Kaynak adres"
            required
            value={value.from}
            onChange={(from) => patch({ from })}
            placeholder="/eski-sayfa"
            hint="Site içi yol. Sorgu dizesi (?…) olduğu gibi hedefe aktarılır; büyük/küçük harf fark etmez."
            error={errors.from}
            disabled={pending}
          />
        </div>
        <span className="a-redirects-arrow" aria-hidden="true">
          →
        </span>
        <div onBlur={() => setTouched((t) => ({ ...t, to: true }))}>
          <TextField
            label="Hedef adres"
            required
            value={value.to}
            onChange={(to) => patch({ to })}
            placeholder="/yeni-sayfa ya da https://…"
            hint="Site içi yol ya da https:// ile başlayan tam adres."
            error={errors.to}
            disabled={pending}
          />
        </div>
      </div>

      <SelectField<Kind>
        label="Tür"
        layout="segmented"
        options={KIND_OPTIONS}
        value={value.permanent ? 'permanent' : 'temporary'}
        onChange={(k) => patch({ permanent: k === 'permanent' })}
        disabled={pending}
      />
      <p className="a-hint a-redirects-help">
        Kalıcı: sayfa taşındı, arama motorları yeni adresi kaydeder. Geçici: kısa süreli (kampanya, bakım).
      </p>

      <SelectField<State>
        label="Durum"
        layout="segmented"
        options={STATE_OPTIONS}
        value={value.enabled ? 'on' : 'off'}
        onChange={(s) => patch({ enabled: s === 'on' })}
        disabled={pending}
      />

      <TextField
        label="Not"
        value={value.note}
        onChange={(note) => patch({ note })}
        maxLength={REDIRECT_NOTE_MAX}
        placeholder="Neden eklendi?"
        hint="Sitede gösterilmez, ama yönlendirme kayıtları herkese açık okunur; gizli bilgi yazmayın."
        error={errors.note}
        disabled={pending}
      />

      {formError ? (
        <p className="a-error" role="alert">
          {formError}
        </p>
      ) : null}
      <p className="a-hint a-redirects-help">Zincir ve döngüye izin verilmez. Değişiklikler 1 dakika içinde yayına girer.</p>

      <div className="a-redirects-actions">
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? 'Kaydediliyor…' : id ? 'Kaydet' : 'Yönlendirme ekle'}
        </Button>
        <ButtonLink href="/admin/redirects" variant="ghost">
          Vazgeç
        </ButtonLink>
        {id ? (
          <Button type="button" variant="danger" className="a-redirects-trash" disabled={pending} onClick={() => setConfirmTrash(true)}>
            Çöpe taşı
          </Button>
        ) : null}
      </div>

      <ConfirmDialog
        open={confirmTrash}
        title="Yönlendirme çöpe taşınsın mı?"
        confirmLabel="Çöpe taşı"
        tone="danger"
        busy={pending}
        onCancel={() => setConfirmTrash(false)}
        onConfirm={trash}
      >
        <span className="a-mono">{initial.from}</span> adresi 1 dakika içinde yönlendirmeyi bırakır. Çöp Kutusu’ndan 30 gün
        içinde geri yükleyebilirsiniz.
      </ConfirmDialog>
    </form>
  );
}
