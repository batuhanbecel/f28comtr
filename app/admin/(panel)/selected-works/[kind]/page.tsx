import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { listArtistOptions } from '@/lib/admin/artists';
import { requireCapability } from '@/lib/admin/auth';
import { getScenePortfolio, getSelectedEditorData } from '@/lib/admin/selectedWorks';
import { isSelectedKind, SELECTED_KINDS } from '@/lib/admin/selectedWorks.shared';

import { SelectedEditor } from '../SelectedEditor';

export async function generateMetadata({ params }: { params: Promise<{ kind: string }> }): Promise<Metadata> {
  await requireCapability('selected.manage');
  const { kind } = await params;
  return { title: isSelectedKind(kind) ? SELECTED_KINDS[kind].title : 'Seçili işler' };
}

export default async function SelectedKindPage({ params }: { params: Promise<{ kind: string }> }) {
  await requireCapability('selected.manage');
  const { kind } = await params;
  if (!isSelectedKind(kind)) notFound();
  const cfg = SELECTED_KINDS[kind];
  const [data, artists, scenePool] = await Promise.all([
    getSelectedEditorData(kind),
    cfg.mode === 'work' ? listArtistOptions() : Promise.resolve([]),
    cfg.mode === 'scene' ? getScenePortfolio() : Promise.resolve([]),
  ]);
  return <SelectedEditor key={kind} data={data} artists={artists} scenePool={scenePool} />;
}
