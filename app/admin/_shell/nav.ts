import type { Capability } from '@/lib/admin/permissions';

/** Panel sections, numbered like the site nav. Modules add routes under app/admin/(panel)/<segment>. */
export type AdminNavGroup = 'İçerik' | 'Site' | 'Araçlar' | 'Yönetim';

export interface AdminNavItem {
  index: string;
  label: string;
  href: string;
  /** Short description for the command palette. */
  hint: string;
  /** Hidden for roles without it (the page still checks on the server). */
  cap?: Capability;
  group: AdminNavGroup;
  /** Live count next to the label. */
  badge?: 'messages';
}

export const ADMIN_NAV_GROUPS: readonly AdminNavGroup[] = ['İçerik', 'Site', 'Araçlar', 'Yönetim'];

export const ADMIN_NAV: AdminNavItem[] = [
  { index: '01', label: 'Genel Bakış', href: '/admin', hint: 'Sayılar, taslaklar, son etkinlik', group: 'İçerik' },
  {
    index: '02',
    label: 'AI Çalışmalar',
    href: '/admin/ai-works',
    hint: 'AI işler — liste, sıralama, düzenleme',
    cap: 'content.edit',
    group: 'İçerik',
  },
  {
    index: '03',
    label: 'AI Portfolyo',
    href: '/admin/ai-portfolio',
    hint: 'AI portfolyo görselleri',
    cap: 'portfolio.manage',
    group: 'İçerik',
  },
  {
    index: '04',
    label: 'Sanatçılar',
    href: '/admin/artists',
    hint: 'Fotoğrafçı, retoucher, AI sanatçıları',
    cap: 'content.edit',
    group: 'İçerik',
  },
  {
    index: '05',
    label: 'Prodüksiyon',
    href: '/admin/production',
    hint: 'Prodüksiyon projeleri',
    cap: 'content.edit',
    group: 'İçerik',
  },
  {
    index: '06',
    label: 'Seçili İşler',
    href: '/admin/selected-works',
    hint: 'Anasayfa mozaiği ve şerit',
    cap: 'selected.manage',
    group: 'Site',
  },
  {
    index: '07',
    label: 'Sayfa Metinleri',
    href: '/admin/pages',
    hint: 'Anasayfa, Prodüksiyon, AI, İletişim metinleri',
    cap: 'pages.edit',
    group: 'Site',
  },
  { index: '08', label: 'SEO', href: '/admin/seo', hint: 'Sayfa başlıkları ve açıklamaları', cap: 'seo.edit', group: 'Site' },
  {
    index: '09',
    label: 'Yönlendirmeler',
    href: '/admin/redirects',
    hint: 'Eski adresleri yeni sayfalara yönlendir (301/302)',
    cap: 'redirects.manage',
    group: 'Site',
  },
  {
    index: '10',
    label: 'Site Görselleri',
    href: '/admin/assets',
    hint: 'Logolar, kapaklar, transfer arka planı',
    cap: 'assets.edit',
    group: 'Site',
  },
  {
    index: '11',
    label: 'Ortam Kütüphanesi',
    href: '/admin/media',
    hint: 'Yüklenen tüm görseller, alt metinler',
    cap: 'media.view',
    group: 'Araçlar',
  },
  {
    index: '12',
    label: 'Mesajlar',
    href: '/admin/messages',
    hint: 'İletişim formundan gelen mesajlar',
    cap: 'messages.view',
    group: 'Araçlar',
    badge: 'messages',
  },
  {
    index: '13',
    label: 'Planlı Yayınlar',
    href: '/admin/schedule',
    hint: 'İleri tarihli yayınlama ve kaldırma',
    cap: 'schedule.view',
    group: 'Araçlar',
  },
  {
    index: '14',
    label: 'Instagram',
    href: '/admin/social',
    hint: 'Gönderi, carousel ve story planla ve paylaş',
    cap: 'social.view',
    group: 'Araçlar',
  },
  {
    index: '15',
    label: 'Çöp Kutusu',
    href: '/admin/trash',
    hint: 'Silinen içerikler — 30 gün geri yüklenebilir',
    cap: 'trash.view',
    group: 'Araçlar',
  },
  {
    index: '16',
    label: 'Transfer',
    href: '/transfer',
    hint: 'Müşteriye büyük dosya gönder',
    cap: 'transfer.send',
    group: 'Araçlar',
  },
  {
    index: '17',
    label: 'Etkinlik',
    href: '/admin/activity',
    hint: 'Kim, ne zaman, ne yaptı',
    cap: 'activity.view',
    group: 'Yönetim',
  },
  {
    index: '18',
    label: 'Kullanıcılar',
    href: '/admin/users',
    hint: 'Panel kullanıcıları ve rolleri',
    cap: 'users.manage',
    group: 'Yönetim',
  },
  {
    index: '19',
    label: 'Site Sağlığı',
    href: '/admin/health',
    hint: 'Ayarlar, eksik çeviriler, yedek, önbelleği yenile',
    cap: 'health.view',
    group: 'Yönetim',
  },
];

/** Nav items the given capabilities allow, in order. */
export function visibleNav(caps: readonly Capability[]): AdminNavItem[] {
  const set = new Set(caps);
  return ADMIN_NAV.filter((item) => !item.cap || set.has(item.cap));
}

export function isActive(pathname: string, href: string): boolean {
  return href === '/admin' ? pathname === '/admin' : pathname === href || pathname.startsWith(`${href}/`);
}
