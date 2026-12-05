'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { TYPE_LABELS } from '@/lib/admin/routes';
import { ACTION_LABELS, validateRunAt, type ScheduleAction } from '@/lib/admin/schedule.shared';

import { Button, ButtonLink } from '../../../_ui/Button';
import { DateTimeField } from '../../../_ui/DateTimeField';
import { SelectField } from '../../../_ui/Field';
import { StatusBadge } from '../../../_ui/StatusBadge';
import { useToast } from '../../../_ui/Toast';
import { createScheduleAction } from '../actions';

export function ScheduleForm({
  docId,
  docType,
  label,
  hasDraft,
  isPublished,
}: {
  docId: string;
  docType: string;
  label: string;
  hasDraft: boolean;
  isPublished: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const [action, setAction] = useState<ScheduleAction>(hasDraft || !isPublished ? 'publish' : 'unpublish');
  const [runAt, setRunAt] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  const blocked =
    action === 'publish' && !hasDraft
      ? 'Yayınlanacak bir taslak yok.'
      : action === 'unpublish' && !isPublished
        ? 'Belge şu an yayında değil.'
        : null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const problem = blocked ?? validateRunAt(runAt, new Date());
    if (problem) {
      setError(problem);
      return;
    }
    setError(undefined);
    setBusy(true);
    const res = await createScheduleAction({ docId, docType, action, runAt });
    if (res.ok) {
      toast.success('Planlandı');
      router.push('/admin/schedule');
      router.refresh();
      return;
    }
    setBusy(false);
    setError(res.error ?? 'Planlanamadı.');
  };

  return (
    <form className="sch-form" onSubmit={(e) => void submit(e)} noValidate>
      <div className="sch-docinfo">
        <p className="a-muted">{TYPE_LABELS[docType] ?? docType}</p>
        <p>
          <strong>{label}</strong>{' '}
          <StatusBadge status={hasDraft ? (isPublished ? 'changed' : 'draft') : 'published'} />
        </p>
      </div>
      <SelectField<ScheduleAction>
        label="İşlem"
        layout="segmented"
        value={action}
        onChange={(v) => {
          setAction(v);
          setError(undefined);
        }}
        options={[
          { value: 'publish', label: ACTION_LABELS.publish },
          { value: 'unpublish', label: ACTION_LABELS.unpublish },
        ]}
      />
      <DateTimeField
        label="Tarih ve saat"
        value={runAt}
        onChange={(v) => {
          setRunAt(v);
          setError(undefined);
        }}
        error={error}
        required
      />
      <p className="sch-note">Yayın anında taslağın o anki hâli yayınlanır.</p>
      <div className="sch-actions">
        <Button type="submit" variant="primary" disabled={busy || Boolean(blocked)}>
          {busy ? 'Planlanıyor…' : 'Planla'}
        </Button>
        <ButtonLink href="/admin/schedule" variant="ghost">
          Vazgeç
        </ButtonLink>
      </div>
    </form>
  );
}
