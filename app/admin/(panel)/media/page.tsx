import type { Metadata } from 'next';

import { requireCapability } from '@/lib/admin/auth';

import { PageHeader } from '../../_ui/PageHeader';
import { MediaLibrary } from './MediaLibrary';

export const metadata: Metadata = { title: 'Ortam Kütüphanesi' };

export default async function Page() {
  await requireCapability('media.view');
  return (
    <div className="a-page">
      <PageHeader
        index="10"
        title="Ortam Kütüphanesi"
        intro="Sitedeki tüm görseller. Kullanılmayanları silebilir, alt metinleri düzenleyebilirsiniz."
      />
      <MediaLibrary />
    </div>
  );
}
