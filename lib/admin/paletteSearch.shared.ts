/** Client-safe pieces of the command palette search (lib/admin/paletteSearch.ts). */

export type PaletteSource = 'messages' | 'media' | 'seo' | 'users' | 'redirects';

/** Group headers in the palette; also the `type` of each SearchHit from that source. */
export const PALETTE_GROUP_LABELS: Record<PaletteSource, string> = {
  messages: 'Mesajlar',
  media: 'Görseller',
  seo: 'SEO',
  users: 'Kullanıcılar',
  redirects: 'Yönlendirmeler',
};

const EXTRA_GROUPS = new Set(Object.values(PALETTE_GROUP_LABELS));

/** Palette group of a hit: its own source group, or 'İçerik' for works, artists and projects. */
export function paletteGroupOf(type: string): string {
  return EXTRA_GROUPS.has(type) ? type : 'İçerik';
}
