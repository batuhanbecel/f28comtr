import type { ReactNode } from 'react';

/** Empty state that explains the next step (title + what to do + action). */
export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="a-empty">
      <p className="a-empty__title">{title}</p>
      {children ? <div className="a-muted">{children}</div> : null}
      {action ? <div className="a-empty__action">{action}</div> : null}
    </div>
  );
}
