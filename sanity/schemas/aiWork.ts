import { defineField, defineType } from 'sanity';
import { RobotIcon } from '@sanity/icons';
import { orderRankField, orderRankOrdering } from '@sanity/orderable-document-list';
import { PortfolioImagesInput } from '../components/PortfolioImagesInput';
import { slugifyTr } from '../lib/slugify';
import { hasRoleFilter } from '@/lib/artistRoles';

/**
 * One AI-powered work per document (replaces the single
 * "aiPoweredCollection" document and its "works" array). Fields mirror the
 * legacy "aiPoweredWork" array member 1:1 so the migration copies verbatim;
 * site order comes from orderRank (orderable-document-list lexorank).
 */
export const aiWork = defineType({
  name: 'aiWork',
  title: 'AI Çalışma',
  type: 'document',
  icon: RobotIcon,
  groups: [
    { name: 'basic', title: 'Temel', default: true },
    { name: 'content', title: 'İçerik' },
    { name: 'credits', title: 'Künye & Sosyal' },
    { name: 'seo', title: 'SEO' },
  ],
  orderings: [orderRankOrdering],
  fields: [
    orderRankField({ type: 'aiWork' }),
    defineField({
      group: 'basic',
      name: 'brand',
      title: 'Marka',
      type: 'string',
      description: 'Marka adı, örn. "PUMA"',
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      group: 'basic',
      name: 'title',
      title: 'Başlık',
      type: 'string',
    }),
    defineField({
      group: 'basic',
      name: 'images',
      title: 'Görseller',
      description:
        'Projeye ait tüm görseller (ör. 5 fotoğraf). İlk sıradaki görsel liste ve kapakta kullanılır.',
      type: 'array',
      of: [{ type: 'image', options: { hotspot: true } }],
      components: {
        input: PortfolioImagesInput,
      },
      validation: (Rule) =>
        Rule.custom((images, context) => {
          const doc = (context.document ?? {}) as { image?: unknown };
          if (Array.isArray(images) && images.length > 0) return true;
          if (doc.image) return true;
          return 'En az bir görsel ekleyin';
        }),
    }),
    defineField({
      group: 'basic',
      name: 'image',
      title: 'Görsel (eski — gizli)',
      type: 'image',
      options: { hotspot: true },
      hidden: true,
    }),
    defineField({
      group: 'basic',
      name: 'category',
      title: 'Tür',
      type: 'string',
      options: {
        list: [
          { title: 'Tamamen YZ (Full AI)', value: 'fullAi' },
          { title: 'Hibrit (Hybrid)', value: 'hybrid' },
        ],
        layout: 'radio',
      },
      initialValue: 'fullAi',
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      group: 'basic',
      name: 'slug',
      title: 'Slug (detay sayfası URL)',
      type: 'slug',
      description: '/ai-powered/works/<slug> — başlık veya markadan otomatik üretilir.',
      options: {
        source: (doc) => {
          const d = (doc ?? {}) as { title?: string; brand?: string };
          return d.title || d.brand || 'work';
        },
        maxLength: 80,
        slugify: slugifyTr,
        // Uniqueness is checked by the validation below (published + draft
        // of this document are excluded), so skip the default isUnique.
        isUnique: () => true,
      },
      validation: (Rule) =>
        Rule.required().custom(async (slug, context) => {
          const current = (slug as { current?: string } | undefined)?.current;
          if (!current) return true;
          const rawId = context.document?._id ?? '';
          const baseId = rawId.replace(/^drafts\./, '');
          const client = context.getClient({ apiVersion: '2025-01-01' });
          const taken = await client.fetch<number>(
            `count(*[_type == "aiWork" && slug.current == $slug && !(_id in [$id, $draftId])])`,
            { slug: current, id: baseId, draftId: `drafts.${baseId}` },
          );
          return taken > 0
            ? 'Bu slug başka bir çalışmada da kullanılıyor — iki sayfa aynı adrese düşer. Farklı bir slug girin.'
            : true;
        }),
    }),
    defineField({
      group: 'content',
      name: 'description',
      title: 'Açıklama',
      type: 'text',
      rows: 3,
    }),
    defineField({
      group: 'content',
      name: 'year',
      title: 'Yıl',
      type: 'number',
      validation: (Rule) => Rule.integer().min(2000).max(2100),
    }),
    defineField({
      group: 'content',
      name: 'agency',
      title: 'Ajans',
      type: 'string',
      description: 'Hangi ajansla çalışıldı? (opsiyonel)',
    }),
    defineField({
      group: 'content',
      name: 'tags',
      title: 'Etiketler',
      type: 'array',
      of: [{ type: 'string' }],
      options: { layout: 'tags' },
    }),
    defineField({
      group: 'content',
      name: 'imageAlt',
      title: 'Görsel Alt Metni',
      description:
        'Görseli görmeyen kullanıcılar (ekran okuyucu) ve Google için kısa açıklama, örn. "PUMA Speedcat — stüdyoda kırmızı ayakkabı". Boş bırakılırsa "Marka — Başlık" kullanılır.',
      type: 'string',
      validation: (Rule) => [
        Rule.max(160).warning('Alt metin 160 karakteri geçmesin.'),
        Rule.custom((value) =>
          typeof value === 'string' && value.trim() ? true : 'Alt metin önerilir — erişilebilirlik ve SEO için.',
        ).warning(),
      ],
    }),
    defineField({
      group: 'credits',
      name: 'instagramUrl',
      title: 'Instagram Post URL',
      type: 'url',
      description: "Bu işin Instagram'daki post linki (opsiyonel).",
    }),
    defineField({
      group: 'credits',
      name: 'brandKey',
      title: 'Marka Anahtarı (otomatik)',
      type: 'string',
      // The site derives the filter key from the brand name, so works that
      // share a brand always group together. Kept hidden for legacy data.
      hidden: true,
      description: 'Filtre anahtarı marka adından otomatik üretilir.',
    }),
    defineField({
      group: 'credits',
      name: 'credits',
      title: 'Künye',
      type: 'object',
      description: 'Bu işte yer alan kişiler (opsiyonel).',
      options: { collapsible: true, collapsed: false },
      fields: [
        defineField({
          name: 'photographers',
          title: 'Fotoğrafçı',
          type: 'array',
          description: 'Bu iş için tek fotoğrafçı. Portfolyosu olanları referans olarak seçin.',
          validation: (Rule) => Rule.max(1),
          of: [
            {
              type: 'reference',
              to: [{ type: 'photographer' }],
              options: { filter: hasRoleFilter('PHOTOGRAPHER') },
            },
          ],
        }),
        defineField({
          name: 'aiArtistProfiles',
          title: 'AI Sanatçıları',
          type: 'array',
          description:
            'Sitede portfolyosu olanları referans olarak seç — Görev / Ünvan\'ında "AI Artist" işaretli sanatçılar listelenir.',
          of: [
            {
              type: 'reference',
              to: [{ type: 'photographer' }],
              options: { filter: hasRoleFilter('AI_ARTIST') },
            },
          ],
        }),
        defineField({
          name: 'aiArtists',
          title: 'Diğer AI Sanatçıları',
          type: 'array',
          description: 'Portfolyosu olmayan AI sanatçıları (genelde freelance — isim yeterli).',
          of: [{ type: 'string' }],
          options: { layout: 'tags' },
        }),
        defineField({
          name: 'retouchers',
          title: "Retoucher'lar",
          type: 'array',
          description: 'Sitede portfolyosu olanları referans olarak seç.',
          of: [
            {
              type: 'reference',
              to: [{ type: 'photographer' }],
              options: { filter: hasRoleFilter('RETOUCHER') },
            },
          ],
        }),
      ],
    }),
    defineField({
      group: 'seo',
      name: 'seo',
      title: 'SEO',
      type: 'object',
      description:
        'İsteğe bağlı. Boş alanlarda detay sayfası bugünkü gibi "Marka — Başlık", açıklama ve kapak görselini kullanır.',
      options: { collapsible: true, collapsed: false },
      fields: [
        defineField({
          name: 'title',
          title: 'Arama başlığı',
          type: 'string',
          description: 'Site adı eki (" | f/2.8 Production Agency") otomatik eklenir. Toplam ~60 karakter idealdir.',
          validation: (Rule) => Rule.max(70).warning('Kısa tutmak arama sonuçlarında daha iyi görünür.'),
        }),
        defineField({
          name: 'description',
          title: 'Arama açıklaması',
          type: 'text',
          rows: 3,
          description: 'Meta açıklama. 150–160 karakter idealdir.',
          validation: (Rule) => Rule.max(170).warning('160 karakterin altında tutmak arama sonuçlarında daha iyi görünür.'),
        }),
        defineField({
          name: 'ogImage',
          title: 'Paylaşım görseli (OG)',
          type: 'image',
          description: 'Boşsa kapak görseli kullanılır. 1200×630 önerilir.',
        }),
      ],
    }),
  ],
  preview: {
    select: {
      brand: 'brand',
      title: 'title',
      category: 'category',
      year: 'year',
      cover: 'images.0',
      legacy: 'image',
    },
    prepare({ brand, title, category, year, cover, legacy }) {
      const meta = [category === 'hybrid' ? 'Hibrit' : category ? 'Full AI' : null, year]
        .filter(Boolean)
        .join(' · ');
      return {
        title: brand || 'İsimsiz',
        subtitle: [title, meta].filter(Boolean).join('  —  ') || undefined,
        media: cover ?? legacy,
      };
    },
  },
});
