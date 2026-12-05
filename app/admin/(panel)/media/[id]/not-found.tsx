import Link from 'next/link';

import { EmptyState } from '../../../_ui/EmptyState';

export default function NotFound() {
  return (
    <div className="a-page">
      <EmptyState
        title="Görsel bulunamadı"
        action={
          <Link className="a-link" href="/admin/media">
            Ortam Kütüphanesi’ne dön
          </Link>
        }
      >
        Bu görsel silinmiş ya da adres hatalı olabilir.
      </EmptyState>
    </div>
  );
}
