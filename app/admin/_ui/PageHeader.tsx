import type { ReactNode } from 'react';

/** Section header: mono index + display title left, actions right. */
export function PageHeader({
  index,
  title,
  intro,
  actions,
}: {
  index?: string;
  title: string;
  intro?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="a-pagehead">
      <div>
        {index ? <p className="a-eyebrow a-mono">{index}</p> : null}
        <h1 className="a-h1">{title}</h1>
        {intro ? <p className="a-muted a-pagehead__intro">{intro}</p> : null}
      </div>
      {actions ? <div className="a-pagehead__actions">{actions}</div> : null}
    </header>
  );
}
