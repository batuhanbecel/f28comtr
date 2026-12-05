/** Client-safe model for the "Seçili İşler" pickers (three Sanity fields on two singleton documents). */

import { HOME_SELECTED_WORKS_MAX, SELECTED_WORKS_MAX } from '@/lib/homeSelectedWorks.shared';
import { HOME_AI_SCENE_MAX } from '@/lib/homeV2.shared';

import { randomKey } from './image';
import type { AdminImage } from './types';

export type SelectedKind = 'site' | 'hero' | 'scene';

export interface SelectedKindConfig {
  kind: SelectedKind;
  /** Singleton document id (= type) and the one top-level field this picker owns. */
  docId: 'productionPageCopy' | 'homeV2PageCopy';
  field: 'selectedWorks' | 'works' | 'aiSceneItems';
  max: number;
  title: string;
  intro: string;
  /** Site page that shows the result. */
  previewHref: string;
  /** "work" = artist + portfolio image; "scene" = AI portfolio item references. */
  mode: 'work' | 'scene';
}

export const SELECTED_KINDS: Record<SelectedKind, SelectedKindConfig> = {
  site: {
    kind: 'site',
    docId: 'productionPageCopy',
    field: 'selectedWorks',
    max: SELECTED_WORKS_MAX,
    title: 'Seçili işler',
    intro: 'Anasayfa mozaiği, Prodüksiyon şeridi ve Hakkımızda burada seçtiğiniz işlerden oluşur. Boş bırakılırsa her sanatçıdan günlük değişen bir iş gösterilir.',
    previewHref: '/production',
    mode: 'work',
  },
  hero: {
    kind: 'hero',
    docId: 'homeV2PageCopy',
    field: 'works',
    max: HOME_SELECTED_WORKS_MAX,
    title: 'Anasayfa hero slaytları',
    intro: 'Anasayfa açılışındaki numaralı slaytlar (01–06), aynı sırayla.',
    previewHref: '/',
    mode: 'work',
  },
  scene: {
    kind: 'scene',
    docId: 'homeV2PageCopy',
    field: 'aiSceneItems',
    max: HOME_AI_SCENE_MAX,
    title: 'Anasayfa AI sahnesi',
    intro: 'Kaydırınca sırayla gösterilen AI portfolyo görselleri (en fazla 6). Boş bırakılırsa portfolyonun ilk 4 görseli gösterilir.',
    previewHref: '/',
    mode: 'scene',
  },
};

/** Top-level fields the Seçili İşler pickers own on singleton `docId` (empty for other documents). */
export function pickerFieldsFor(docId: string): string[] {
  return Object.values(SELECTED_KINDS)
    .filter((k) => k.docId === docId)
    .map((k) => k.field);
}

export function isSelectedKind(v: string): v is SelectedKind {
  return v === 'site' || v === 'hero' || v === 'scene';
}

export interface SelectedWorkItem {
  [key: string]: unknown;
  _key: string;
  photographer: string;
  image: AdminImage;
  workTitle: string;
}

interface RawWork {
  _key?: string;
  photographer?: { _ref?: string };
  image?: { asset?: { _ref?: string }; hotspot?: AdminImage['hotspot']; crop?: AdminImage['crop'] };
  workTitle?: string;
}

export function worksToForm(raw: unknown): SelectedWorkItem[] {
  if (!Array.isArray(raw)) return [];
  const out: SelectedWorkItem[] = [];
  for (const w of raw as RawWork[]) {
    const ref = w.image?.asset?._ref;
    if (!w.photographer?._ref || !ref) continue;
    out.push({
      _key: w._key ?? randomKey(),
      photographer: w.photographer._ref,
      image: {
        _type: 'image',
        _key: randomKey(),
        asset: { _type: 'reference', _ref: ref },
        ...(w.image?.hotspot ? { hotspot: w.image.hotspot } : {}),
        ...(w.image?.crop ? { crop: w.image.crop } : {}),
      },
      workTitle: w.workTitle ?? '',
    });
  }
  return out;
}

export function sceneToForm(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return (raw as { _ref?: string }[]).map((r) => r._ref).filter((x): x is string => Boolean(x));
}
