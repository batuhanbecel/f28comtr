import { Skeleton } from '../../_ui/Skeleton';

/** Rows placeholder while the list loads. */
export function RedirectsRowsSkeleton() {
  return (
    <div className="a-redirects-skel" aria-busy="true" aria-label="Yükleniyor">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="a-redirects-skel__row">
          <Skeleton width="30%" height={14} />
          <Skeleton width="40%" height={14} />
          <Skeleton width={56} height={14} />
        </div>
      ))}
    </div>
  );
}

/** Full page placeholder (route loading.tsx). */
export function RedirectsPageSkeleton() {
  return (
    <div className="a-page" aria-busy="true" aria-label="Yükleniyor">
      <div className="a-pagehead">
        <div className="a-stack">
          <Skeleton width={40} height={12} />
          <Skeleton width={260} height={40} />
        </div>
      </div>
      <RedirectsRowsSkeleton />
    </div>
  );
}
