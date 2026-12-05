import { PageHeader } from '../../_ui/PageHeader';
import { Skeleton } from '../../_ui/Skeleton';
import './trash.css';

export default function Loading() {
  return (
    <div className="a-page" aria-busy="true">
      <PageHeader index="13" title="Çöp Kutusu" intro="Silinen içerikler 30 gün burada kalır, sonra otomatik silinir." />
      <div className="tr-skel">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} height={44} />
        ))}
      </div>
    </div>
  );
}
