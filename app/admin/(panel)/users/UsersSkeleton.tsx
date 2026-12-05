import { Skeleton } from '../../_ui/Skeleton';

/** Table-shaped placeholder for the users and activity lists. */
export function UsersSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div aria-busy="true" aria-label="Yükleniyor" className="a-stack" style={{ marginTop: '1.5rem' }}>
      <Skeleton width={320} height={44} />
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} height={44} />
      ))}
    </div>
  );
}

export function UsersPageSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="a-page" aria-busy="true" aria-label="Yükleniyor">
      <div className="a-pagehead">
        <div className="a-stack">
          <Skeleton width={40} height={12} />
          <Skeleton width={260} height={40} />
        </div>
      </div>
      <UsersSkeleton rows={rows} />
    </div>
  );
}
