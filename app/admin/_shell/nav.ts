/** Panel sections, numbered like the site nav. Modules add routes under app/admin/(panel)/<segment>. */
export interface AdminNavItem {
  index: string;
  label: string;
  href: string;
  /** Short description for the command palette. */
  hint: string;
}

export const ADMIN_NAV: AdminNavItem[] = [
  { index: '01', label: 'Genel Bakış', href: '/admin', hint: 'Sayılar, taslaklar, içerik sağlığı' },
  { index: '02', label: 'AI Çalışmalar', href: '/admin/ai-works', hint: 'AI işler — liste, sıralama, düzenleme' },
  { index: '03', label: 'AI Portfolyo', href: '/admin/ai-portfolio', hint: 'AI portfolyo görselleri' },
  { index: '04', label: 'Sanatçılar', href: '/admin/artists', hint: 'Fotoğrafçı, retoucher, AI sanatçıları' },
  { index: '05', label: 'Prodüksiyon', href: '/admin/production', hint: 'Prodüksiyon projeleri' },
  { index: '06', label: 'Seçili İşler', href: '/admin/selected-works', hint: 'Anasayfa mozaiği ve şerit' },
  { index: '07', label: 'Sayfa Metinleri', href: '/admin/pages', hint: 'Anasayfa, Prodüksiyon, AI, İletişim metinleri' },
  { index: '08', label: 'SEO', href: '/admin/seo', hint: 'Sayfa başlıkları ve açıklamaları' },
  { index: '09', label: 'Site Görselleri', href: '/admin/assets', hint: 'Logolar, kapaklar, site geneli görseller' },
];

export function isActive(pathname: string, href: string): boolean {
  return href === '/admin' ? pathname === '/admin' : pathname === href || pathname.startsWith(`${href}/`);
}
