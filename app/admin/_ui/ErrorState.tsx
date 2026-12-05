'use client';

import { Button } from './Button';
import { Icon } from './Icon';

/** Inline failure for a widget or list: what failed, why (optional), and a retry when possible. */
export function ErrorState({ title, detail, retry }: { title: string; detail?: string; retry?: () => void }) {
  return (
    <div className="a-errorstate" role="alert">
      <p className="a-errorstate__title">
        <Icon name="alert" size={16} /> {title}
      </p>
      {detail ? <p className="a-muted a-errorstate__detail">{detail}</p> : null}
      {retry ? (
        <Button size="sm" variant="secondary" onClick={retry}>
          Tekrar dene
        </Button>
      ) : null}
    </div>
  );
}
