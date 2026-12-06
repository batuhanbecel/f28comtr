import { defineField, defineType } from 'sanity';
import { UsersIcon } from '@sanity/icons';

/**
 * "Hakkımızda" page copy (singleton, _id "aboutPageCopy"). Every field is
 * optional: an empty field falls back to today's text from lib/translations.ts
 * (or, for the numbers, to the Prodüksiyon Sayfası figures), so the live page
 * only changes once an editor fills something in. Resolver:
 * lib/aboutPage.shared.ts. Admin editor: lib/admin/pageFields.ts (ABOUT).
 */
export const aboutPageCopy = defineType({
  name: 'aboutPageCopy',
  title: 'Hakkımızda Sayfası',
  type: 'document',
  icon: UsersIcon,
  groups: [
    { name: 'hero', title: 'Üst Bölüm', default: true },
    { name: 'stats', title: 'Rakamlar' },
    { name: 'brands', title: 'Markalar & Ajanslar' },
  ],
  fields: [
    // ── Hero ────────────────────────────────────────────────────────────
    defineField({
      group: 'hero',
      name: 'sectionLabel',
      title: 'Bölüm Etiketi',
      description: 'Boşsa: "İstanbul — 2008\'den Beri" / "Istanbul — Since 2008".',
      type: 'localizedString',
    }),
    defineField({
      group: 'hero',
      name: 'heading',
      title: 'Başlık',
      description: 'Boşsa: "Prodüksiyon tutkumuz" / "Production is our life".',
      type: 'localizedString',
    }),
    defineField({
      group: 'hero',
      name: 'description',
      title: 'Açıklama',
      description: 'Başlığın yanındaki giriş metni. Boşsa mevcut metin kullanılır.',
      type: 'localizedText',
    }),

    // ── Stats ───────────────────────────────────────────────────────────
    defineField({
      group: 'stats',
      name: 'statsLabel',
      title: 'Rakamlar Etiketi',
      description: 'Boşsa: "2008\'den beri" / "Since 2008".',
      type: 'localizedString',
    }),
    defineField({
      group: 'stats',
      name: 'statsHeading',
      title: 'Rakamlar Başlığı',
      description: 'Boşsa: "Rakamlarla stüdyo" / "The studio in numbers".',
      type: 'localizedString',
    }),
    defineField({
      group: 'stats',
      name: 'stats',
      title: 'Rakamlar',
      description:
        'Boş bırakılan rakam ve etiketler Prodüksiyon Sayfası → İstatistikler alanından gelir; sanatçı sayısı boşsa otomatik sayılır.',
      type: 'object',
      options: { collapsible: true, collapsed: false },
      fields: [
        defineField({ name: 'projectsValue', title: 'Proje sayısı (örn. 1000+)', type: 'string' }),
        defineField({ name: 'projectsLabel', title: 'Proje etiketi', type: 'localizedString' }),
        defineField({ name: 'brandsValue', title: 'Marka sayısı (örn. 150+)', type: 'string' }),
        defineField({ name: 'brandsLabel', title: 'Marka etiketi', type: 'localizedString' }),
        defineField({
          name: 'artistsValue',
          title: 'Sanatçı sayısı',
          description: 'Boşsa yayındaki sanatçı sayısı otomatik gösterilir.',
          type: 'string',
        }),
        defineField({
          name: 'artistsLabel',
          title: 'Sanatçı etiketi',
          description: 'Boşsa: "Sanatçı" / "Artists".',
          type: 'localizedString',
        }),
        defineField({ name: 'sinceYear', title: 'Kuruluş yılı (örn. 2008)', type: 'string' }),
        defineField({
          name: 'sinceLabel',
          title: 'Kuruluş etiketi',
          description: 'Boşsa: "Kuruluş, İstanbul" / "Founded in Istanbul".',
          type: 'localizedString',
        }),
      ],
    }),

    // ── Brands ──────────────────────────────────────────────────────────
    defineField({
      group: 'brands',
      name: 'clientsLabel',
      title: 'Müşteriler Etiketi',
      description: 'Boşsa: "Birlikte Çalıştıklarımız" / "Who We Work With". Logolar Site Görselleri & Logolar\'dan gelir.',
      type: 'localizedString',
    }),
    defineField({
      group: 'brands',
      name: 'clientsHeading',
      title: 'Müşteriler Başlığı',
      description: 'Boşsa: "Müşteriler" / "Clients".',
      type: 'localizedString',
    }),
    defineField({
      group: 'brands',
      name: 'partnersLabel',
      title: 'Ajanslar Etiketi',
      description: 'Boşsa: "İşbirlikleri" / "Collaborations".',
      type: 'localizedString',
    }),
    defineField({
      group: 'brands',
      name: 'partnersHeading',
      title: 'Ajanslar Başlığı',
      description: 'Boşsa: "Ortak ajanslar" / "Partner agencies".',
      type: 'localizedString',
    }),
  ],
  preview: {
    prepare() {
      return { title: 'Hakkımızda Sayfası' };
    },
  },
});
