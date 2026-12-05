import type { Metadata } from 'next';

import { listAiWorks } from '@/lib/admin/aiWorks';
import { requireAdmin } from '@/lib/admin/auth';

import { ButtonLink } from '../../_ui/Button';
import { PageHeader } from '../../_ui/PageHeader';
import { AiWorksList } from './AiWorksList';

export const metadata: Metadata = { title: 'AI Çalışmalar' };

export default async function AiWorksPage() {
  await requireAdmin();
  const works = await listAiWorks();
  return (
    <div className="a-page">
      <PageHeader
        index="02"
        title="AI çalışmalar"
        intro="Sıra sitedeki sıradır: sürükleyin ya da oklarla taşıyın, değişiklik hemen yayına girer."
        actions={
          <ButtonLink href="/admin/ai-works/new" icon="plus" variant="primary">
            Yeni AI iş
          </ButtonLink>
        }
      />
      <AiWorksList initial={works} />
    </div>
  );
}
