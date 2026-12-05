'use client';

import { useState } from 'react';

import { Button } from './Button';
import { ConfirmDialog } from './ConfirmDialog';

export interface BulkAction {
  label: string;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  onRun: () => void | Promise<void>;
  /** Ask first (destructive actions). */
  confirm?: { title: string; body?: string; confirmLabel?: string };
}

/** Sticky bottom bar for the selected rows: "3 öğe seçildi", actions, Seçimi kaldır. Hidden with no selection. */
export function BulkBar({ count, actions, onClear }: { count: number; actions: BulkAction[]; onClear: () => void }) {
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<BulkAction | null>(null);

  if (count <= 0) return null;

  const run = async (action: BulkAction) => {
    setBusy(true);
    try {
      await action.onRun();
    } finally {
      setBusy(false);
      setPending(null);
    }
  };

  return (
    <div className="a-bulkbar" role="region" aria-label="Toplu işlemler">
      <p className="a-bulkbar__count" aria-live="polite">
        <span className="a-mono">{count}</span> öğe seçildi
      </p>
      <div className="a-bulkbar__actions">
        {actions.map((action) => (
          <Button
            key={action.label}
            size="sm"
            variant={action.variant ?? 'secondary'}
            disabled={busy}
            onClick={() => (action.confirm ? setPending(action) : void run(action))}
          >
            {action.label}
          </Button>
        ))}
        <Button size="sm" variant="ghost" onClick={onClear} disabled={busy}>
          Seçimi kaldır
        </Button>
      </div>
      <ConfirmDialog
        open={pending !== null}
        title={pending?.confirm?.title ?? ''}
        confirmLabel={pending?.confirm?.confirmLabel ?? pending?.label}
        tone={pending?.variant === 'danger' ? 'danger' : 'primary'}
        busy={busy}
        onConfirm={() => pending && void run(pending)}
        onCancel={() => setPending(null)}
      >
        {pending?.confirm?.body}
      </ConfirmDialog>
    </div>
  );
}
