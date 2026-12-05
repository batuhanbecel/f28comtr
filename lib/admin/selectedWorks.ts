import 'server-only';

import { listPortfolioItems } from './aiPortfolio';
import { adminClient } from './client';
import { getDocWithDraft } from './docs';
import { randomKey } from './image';
import { isPlainId, sanitizeImage, sanitizeImages, str, toSingleImage } from './sanitize';
import { sceneToForm, SELECTED_KINDS, worksToForm, type SelectedKind, type SelectedWorkItem } from './selectedWorks.shared';
import { docStatus, type AdminImage, type DocStatus } from './types';

export interface SelectedEditorData {
  kind: SelectedKind;
  /** Work items (kinds "site" / "hero") or empty. */
  works: SelectedWorkItem[];
  /** AI portfolio item ids (kind "scene") or empty. */
  scene: string[];
  status: DocStatus;
  /** Does the singleton document exist at all (draft or published)? */
  exists: boolean;
}

export async function getSelectedEditorData(kind: SelectedKind): Promise<SelectedEditorData> {
  const cfg = SELECTED_KINDS[kind];
  const { doc, hasDraft, isPublished } = await getDocWithDraft<Record<string, unknown>>(cfg.docId);
  const raw = doc?.[cfg.field];
  return {
    kind,
    works: cfg.mode === 'work' ? worksToForm(raw) : [],
    scene: cfg.mode === 'scene' ? sceneToForm(raw) : [],
    status: docStatus(hasDraft, isPublished),
    exists: Boolean(doc),
  };
}

/** Counts + status for the index page. */
export async function getSelectedSummary(): Promise<Record<SelectedKind, { count: number; status: DocStatus }>> {
  const out = {} as Record<SelectedKind, { count: number; status: DocStatus }>;
  const docs = new Map<string, Awaited<ReturnType<typeof getDocWithDraft<Record<string, unknown>>>>>();
  for (const kind of Object.keys(SELECTED_KINDS) as SelectedKind[]) {
    const cfg = SELECTED_KINDS[kind];
    if (!docs.has(cfg.docId)) docs.set(cfg.docId, await getDocWithDraft<Record<string, unknown>>(cfg.docId));
    const d = docs.get(cfg.docId)!;
    const raw = d.doc?.[cfg.field];
    out[kind] = { count: Array.isArray(raw) ? raw.length : 0, status: docStatus(d.hasDraft, d.isPublished) };
  }
  return out;
}

/** Portfolio images of one artist, for the picker (asset ref + hotspot/crop kept). */
export async function getArtistPortfolioImages(artistId: string): Promise<AdminImage[]> {
  if (!isPlainId(artistId)) return [];
  const rows = await adminClient().fetch<unknown[]>(
    `coalesce(*[_id == $draft][0].portfolioImages, *[_id == $id][0].portfolioImages, [])`,
    { id: artistId, draft: `drafts.${artistId}` },
  );
  return sanitizeImages(rows, 500) ?? [];
}

/** AI portfolio images for the scene picker: published only (a never-published draft cannot appear on the home scene). */
export async function getScenePortfolio() {
  return (await listPortfolioItems()).filter((item) => item.status !== 'draft');
}

/** Whitelist + coerce one picker value into the Sanity field value. */
export function sanitizeSelectedValue(kind: SelectedKind, value: unknown): unknown[] {
  const cfg = SELECTED_KINDS[kind];
  if (!Array.isArray(value)) return [];
  if (cfg.mode === 'scene') {
    const ids = Array.from(new Set(value.filter(isPlainId))).slice(0, cfg.max);
    return ids.map((ref) => ({ _type: 'reference', _ref: ref, _key: randomKey() }));
  }
  const out: unknown[] = [];
  for (const raw of value.slice(0, cfg.max)) {
    const w = raw as Partial<SelectedWorkItem> | null;
    const image = sanitizeImage(w?.image);
    if (!w || !isPlainId(w.photographer) || !image) continue;
    const workTitle = str(w.workTitle, 160)?.trim();
    out.push({
      _type: 'homeSelectedWork',
      _key: typeof w._key === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(w._key) ? w._key : randomKey(),
      photographer: { _type: 'reference', _ref: w.photographer },
      image: toSingleImage(image),
      ...(workTitle ? { workTitle } : {}),
    });
  }
  return out;
}
