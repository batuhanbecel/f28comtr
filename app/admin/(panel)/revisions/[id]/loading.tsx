import { PageHeader } from '../../../_ui/PageHeader';
import { Skeleton } from '../../../_ui/Skeleton';
import '../revisions.css';

export default function Loading() {
  return (
    <div className="a-page" aria-busy="true">
      <PageHeader title="Geçmiş" intro="Sürümler yükleniyor…" />
      <div className="rv-layout">
        <div className="rv-list rv-skel">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} height={44} />
          ))}
        </div>
        <div className="rv-detail rv-skel">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} height={28} />
          ))}
        </div>
      </div>
    </div>
  );
}
