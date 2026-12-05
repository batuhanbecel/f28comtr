import type { Metadata } from 'next';

import { requireAdmin } from '@/lib/admin/auth';
import { listProductionProjects } from '@/lib/admin/production';

import { ButtonLink } from '../../_ui/Button';
import { PageHeader } from '../../_ui/PageHeader';
import { ProductionList } from './ProductionList';

export const metadata: Metadata = { title: 'Prodüksiyon' };

export default async function ProductionPage() {
  await requireAdmin();
  const projects = await listProductionProjects();
  return (
    <div className="a-page">
      <PageHeader
        index="05"
        title="Prodüksiyon"
        intro="Sıra /production sayfasındaki sıradır: sürükleyin ya da oklarla taşıyın, değişiklik hemen yayına girer."
        actions={
          <ButtonLink href="/admin/production/new" icon="plus" variant="primary">
            Yeni proje
          </ButtonLink>
        }
      />
      <ProductionList initial={projects} />
    </div>
  );
}
