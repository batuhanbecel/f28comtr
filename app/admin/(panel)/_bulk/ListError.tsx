import Link from 'next/link';

import { ErrorState } from '../../_ui/ErrorState';
import { PageHeader } from '../../_ui/PageHeader';

/** Loader failure for a content list: header, message and a retry link (reloads the same URL). */
export function ListError({ index, title, href }: { index: string; title: string; href: string }) {
  return (
    <div className="a-page">
      <PageHeader index={index} title={title} />
      <ErrorState title="İçerik listesi yüklenemedi." detail="Sanity bağlantısını kontrol edip sayfayı yeniden yükleyin." />
      <p>
        <Link className="a-link" href={href}>
          Tekrar dene
        </Link>
      </p>
    </div>
  );
}
