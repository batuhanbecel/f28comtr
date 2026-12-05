import type { DocStatus } from '@/lib/admin/types';

export type BadgeStatus = DocStatus | 'scheduled' | 'trash';

const LABELS: Record<BadgeStatus, string> = {
  published: 'Yayında',
  draft: 'Taslak',
  changed: 'Değişiklik var',
  scheduled: 'Planlı',
  trash: 'Çöpte',
};

export function StatusBadge({ status }: { status: BadgeStatus }) {
  return (
    <span className={`a-status a-status--${status}`}>
      <span className="a-status__dot" aria-hidden="true" />
      {LABELS[status]}
    </span>
  );
}
