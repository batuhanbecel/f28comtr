import type { Metadata } from 'next';
import Link from 'next/link';

import { requireCapability } from '@/lib/admin/auth';
import { getSelectedSummary } from '@/lib/admin/selectedWorks';
import { SELECTED_KINDS, type SelectedKind } from '@/lib/admin/selectedWorks.shared';

import { Icon } from '../../_ui/Icon';
import { PageHeader } from '../../_ui/PageHeader';
import { StatusBadge } from '../../_ui/StatusBadge';
import './picker.css';

export const metadata: Metadata = { title: 'Seçili İşler' };

const ORDER: SelectedKind[] = ['site', 'hero', 'scene'];

export default async function SelectedWorksPage() {
  await requireCapability('selected.manage');
  const summary = await getSelectedSummary();
  return (
    <div className="a-page">
      <PageHeader
        index="06"
        title="Seçili işler"
        intro="Sitenin vitrin listeleri. Her liste ayrı düzenlenir; sıralamak için sürükleyin, hazır olunca Yayınla’ya basın."
      />
      <ul className="a-rows" aria-label="Listeler">
        {ORDER.map((kind, i) => {
          const cfg = SELECTED_KINDS[kind];
          const s = summary[kind];
          return (
            <li key={kind}>
              <Link href={`/admin/selected-works/${kind}`} className="a-row" style={{ alignItems: 'center' }}>
                <span className="a-mono a-faint">{String(i + 1).padStart(2, '0')}</span>
                <span className="sw-label">
                  <strong>{cfg.title}</strong>
                  <span className="a-muted">{cfg.intro}</span>
                </span>
                <span className="a-row__meta a-mono">
                  {s.count}/{cfg.max}
                </span>
                <StatusBadge status={s.status} />
                <Icon name="right" size={16} />
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
