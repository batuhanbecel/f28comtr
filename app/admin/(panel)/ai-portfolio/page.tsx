import type { Metadata } from 'next';

import { listPortfolioItems, listPortfolioTags } from '@/lib/admin/aiPortfolio';
import { requireCapability } from '@/lib/admin/auth';

import { PageHeader } from '../../_ui/PageHeader';
import { AiPortfolioDesk } from './AiPortfolioDesk';

export const metadata: Metadata = { title: 'AI Portfolyo' };

export default async function AiPortfolioPage() {
  await requireCapability('portfolio.manage');
  const [items, tags] = await Promise.all([listPortfolioItems(), listPortfolioTags()]);
  return (
    <div className="a-page">
      <PageHeader
        index="03"
        title="AI portfolyo"
        intro="Görselleri toplu yükleyin, birden çok görseli seçip etiketleyin, sürükleyerek sıralayın. Değişiklikler hemen yayına girer."
      />
      <AiPortfolioDesk initialItems={items} initialTags={tags} />
    </div>
  );
}
