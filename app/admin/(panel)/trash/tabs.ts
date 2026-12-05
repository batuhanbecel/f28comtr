/** Type filter tabs of the trash list (shared by the server page and the client list). */
export const TRASH_TABS = [
  { value: 'all', label: 'Tümü' },
  { value: 'aiWork', label: 'AI çalışma' },
  { value: 'photographer', label: 'Sanatçı' },
  { value: 'productionProject', label: 'Prodüksiyon' },
  { value: 'aiPortfolioItem', label: 'AI portfolyo' },
  { value: 'seoOverride', label: 'SEO' },
] as const;

export type TrashTabValue = (typeof TRASH_TABS)[number]['value'];

export function isTrashTab(value: unknown): value is TrashTabValue {
  return TRASH_TABS.some((t) => t.value === value);
}
