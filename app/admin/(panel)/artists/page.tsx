import type { Metadata } from 'next';

import { listArtists } from '@/lib/admin/artistsAdmin';
import { requireAdmin } from '@/lib/admin/auth';

import { ButtonLink } from '../../_ui/Button';
import { PageHeader } from '../../_ui/PageHeader';
import { ArtistsList } from './ArtistsList';

export const metadata: Metadata = { title: 'Sanatçılar' };

export default async function ArtistsPage() {
  await requireAdmin();
  const artists = await listArtists();
  return (
    <div className="a-page">
      <PageHeader
        index="04"
        title="Sanatçılar"
        intro="Fotoğrafçı, retoucher ve AI sanatçıları. Sıra /portfolios sayfasındaki sıradır: sürükleyin ya da oklarla taşıyın, hemen yayına girer."
        actions={
          <ButtonLink href="/admin/artists/new" icon="plus" variant="primary">
            Yeni sanatçı
          </ButtonLink>
        }
      />
      <ArtistsList initial={artists} />
    </div>
  );
}
