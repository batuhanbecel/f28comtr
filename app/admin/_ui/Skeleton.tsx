/** Shimmer-free skeleton blocks (static, so reduced motion needs nothing). */
export function Skeleton({ width = '100%', height = 16, className }: { width?: number | string; height?: number | string; className?: string }) {
  return <span className={`a-skel ${className ?? ''}`} style={{ width, height }} aria-hidden="true" />;
}

export function PageSkeleton({ tiles = 8 }: { tiles?: number }) {
  return (
    <div className="a-page" aria-busy="true" aria-label="Yükleniyor">
      <div className="a-pagehead">
        <div className="a-stack">
          <Skeleton width={40} height={12} />
          <Skeleton width={260} height={40} />
        </div>
      </div>
      <div className="a-skelgrid">
        {Array.from({ length: tiles }, (_, i) => (
          <Skeleton key={i} height={160} />
        ))}
      </div>
    </div>
  );
}
