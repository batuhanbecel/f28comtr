import type { DocStatus } from '@/lib/admin/types';

const LABELS: Record<DocStatus, string> = {
  published: 'Yayında',
  draft: 'Taslak',
  changed: 'Değişiklik var',
};

export function StatusBadge({ status }: { status: DocStatus }) {
  return (
    <span className={`a-status a-status--${status}`}>
      <span className="a-status__dot" aria-hidden="true" />
      {LABELS[status]}
    </span>
  );
}
